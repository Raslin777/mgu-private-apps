#include <algorithm>
#include <cerrno>
#include <chrono>
#include <cstring>
#include <fstream>
#include <iostream>
#include <map>
#include <optional>
#include <set>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>
#include <poll.h>
#include <fcntl.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <time.h>
#include <unistd.h>

using namespace std;
using namespace std::chrono;
using Clock = steady_clock;

// Minimal bounded JSON reader. Keep string tokens quoted exactly as supplied by
// the manager, so SSIDs (including quotes, Unicode and backslashes) are not
// interpreted as commands or re-encoded incorrectly.
struct Json {
    char kind = 0;
    string raw;
    map<string, Json> fields;
    vector<Json> items;
    const Json& get(const string& key) const {
        static const Json empty;
        auto i=fields.find(key); return i==fields.end()?empty:i->second;
    }
    bool is(const string& v) const { return raw==v; }
};
struct Parser {
    const string& s; size_t i=0;
    void ws(){while(i<s.size() && (s[i]==' '||s[i]=='\n'||s[i]=='\r'||s[i]=='\t')) ++i;}
    [[noreturn]] void fail(){throw runtime_error("invalid JSON");}
    char peek(){ws(); if(i>=s.size()) fail(); return s[i];}
    void expect(char c){if(peek()!=c) fail(); ++i;}
    string str(){
        expect('"'); size_t start=i-1;
        while(i<s.size()){
            unsigned char c=s[i++];
            if(c=='"') return s.substr(start,i-start);
            if(c<32) fail();
            if(c=='\\'){
                if(i>=s.size()) fail();
                char e=s[i++];
                if(e=='u'){for(int j=0;j<4;j++){if(i>=s.size()||!isxdigit(static_cast<unsigned char>(s[i++])))fail();}}
                else if(e!=34 && e!=92 && e!=47 && string("bfnrt").find(e)==string::npos) fail();
            }
        }
        fail();
    }
    Json value(int depth=0){
        if(depth>24)fail();
        char c=peek(); Json v; v.kind=c;
        if(c=='"'){v.raw=str();return v;}
        if(c=='{'){
            ++i; if(peek()=='}'){++i;return v;}
            for(;;){if(peek()!='"')fail(); string k=str(); expect(':');
                if(!v.fields.emplace(k,value(depth+1)).second)fail();
                char n=peek();++i;if(n=='}')return v;if(n!=',')fail();}
        }
        if(c=='['){
            ++i;if(peek()==']'){++i;return v;}
            for(;;){v.items.push_back(value(depth+1));char n=peek();++i;if(n==']')return v;if(n!=',')fail();}
        }
        size_t start=i;
        while(i<s.size() && string(",]} \r\n\t").find(s[i])==string::npos)++i;
        v.raw=s.substr(start,i-start);
        if(v.raw=="true"||v.raw=="false"||v.raw=="null")return v;
        // Status also includes numeric values such as RSSI/frequency.
        size_t p=0; if(p<v.raw.size()&&v.raw[p]=='-')++p;
        auto digits=[&]{size_t a=p;while(p<v.raw.size()&&v.raw[p]>='0'&&v.raw[p]<='9')++p;return p>a;};
        if(!digits())fail();
        if(p<v.raw.size()&&v.raw[p]=='.'){++p;if(!digits())fail();}
        if(p<v.raw.size()&&(v.raw[p]=='e'||v.raw[p]=='E')){++p;if(p<v.raw.size()&&(v.raw[p]=='+'||v.raw[p]=='-'))++p;if(!digits())fail();}
        if(p!=v.raw.size())fail();
        return v;
    }
    Json parse(){Json j=value();ws();if(i!=s.size())fail();return j;}
};
static Json parse(const string& s){return Parser{s}.parse();}
static string key(const string& s){return "\""+s+"\"";}
struct Policy {
    int scan_seconds=5, retry_seconds=60;
    bool scan=true, connect=true;
    optional<long long> scan_at, connect_at;
    size_t next=0;
    string decide(const Json& root,long long now){
        auto& w=root.get(key("wifi"));
        if(!w.get(key("enabled")).is("true")) return "";
        auto& be=w.get(key("backend"));
        if(!be.is(key("car-supplicant"))&&!be.is(key("mgu-wpa")))return "";
        auto& paused=w.get(key("paused"));
        if(paused.kind && !paused.is(key("")) && !paused.is("null") && !paused.is(key("carplay")) && !paused.is(key("android-auto")))return "";
        auto& link=w.get(key("link"));
        bool joined=link.is(key("online"))||link.is(key("connected"));
        bool idle=link.is(key("idle"))||link.is(key("scanning"));
        if(!joined&&!idle)return "";
        // Do not force a second connection if Wi-Fi is already associated.
        // The Store owns all credentials and chooses the actual radio.
        vector<string> saved;
        for(auto& n:w.get(key("saved")).items)
            if(n.kind=='"' && n.raw!="\"\"" && n.raw.size()<=256 &&
               find(saved.begin(),saved.end(),n.raw)==saved.end())saved.push_back(n.raw);
        // Prefer an explicit connection request over a scan when disconnected.
        if(!joined && connect && !saved.empty() &&
           (!connect_at || now-*connect_at>=retry_seconds)){
            string ssid=saved[next%saved.size()];++next;
            connect_at=now;scan_at=now;
            return "{\"op\":\"wifi-connect\",\"ssid\":"+ssid+"}\n";
        }
        // Avoid interfering with the just-issued connection while status
        // catches up. Never scan a link reported as actively connecting.
        if(!joined && connect_at && now-*connect_at<12)return "";
        if(scan && (!scan_at || now-*scan_at>=scan_seconds)){
            scan_at=now;
            return "{\"op\":\"wifi-scan\"}\n";
        }
        return "";
    }
};

static bool request(const string& path,const string& message){
    if(path.size()>=sizeof(sockaddr_un::sun_path))return false;
    int fd=socket(AF_UNIX,SOCK_STREAM|SOCK_NONBLOCK|SOCK_CLOEXEC,0);if(fd<0)return false;
    struct Close {int fd;~Close(){close(fd);}} guard{fd};
    sockaddr_un addr{};addr.sun_family=AF_UNIX;memcpy(addr.sun_path,path.c_str(),path.size()+1);
    auto end=Clock::now()+seconds(2);
    auto wait=[&](short events){while(true){auto ms=duration_cast<milliseconds>(end-Clock::now()).count();if(ms<=0)return false;pollfd p{fd,events,0};int n=poll(&p,1,(int)ms);if(n<0&&errno==EINTR)continue;return n>0&&(p.revents&(events|POLLHUP));}};
    if(connect(fd,reinterpret_cast<sockaddr*>(&addr),sizeof(addr))<0){
        if(errno!=EINPROGRESS||!wait(POLLOUT))return false;
        int err=0;socklen_t len=sizeof(err);if(getsockopt(fd,SOL_SOCKET,SO_ERROR,&err,&len)<0||err)return false;
    }
    for(size_t sent=0;sent<message.size();){
        if(!wait(POLLOUT)) return false;
        auto n=send(fd,message.data()+sent,message.size()-sent,MSG_NOSIGNAL);
        if(n<0&&(errno==EAGAIN||errno==EINTR))continue;
        if(n<=0)return false;
        sent+=n;
    }
    string reply;char buf[512];
    while(reply.size()<4096 && wait(POLLIN)){
        auto n=recv(fd,buf,sizeof(buf),0);
        if(n<0&&(errno==EAGAIN||errno==EINTR))continue;
        if(n<=0)break;
        reply.append(buf,n);
        auto nl=reply.find('\n');if(nl!=string::npos){
            try{return parse(reply.substr(0,nl)).get(key("ok")).is("true");}catch(...){return false;}
        }
    }
    return false;
}
static string read_status(const string& path){
    ifstream f(path);if(!f)return "";
    string s(131073,'\0');f.read(s.data(),s.size());s.resize(f.gcount());return s.size()>131072?"":s;
}
static long long boot_seconds(){timespec t{};return clock_gettime(CLOCK_BOOTTIME,&t)==0?t.tv_sec:0;}
static long long active_seconds(){return duration_cast<seconds>(Clock::now().time_since_epoch()).count();}
#ifndef UNIT_TEST
int main(int argc,char** argv){
    Policy p; bool once=false;
    string status="/run/mgu-uplink/status.json", sock="/run/mgu-uplink/ctl.sock";
    try {
        for(int i=1;i<argc;++i){
            string a=argv[i];
            auto arg=[&](){if(++i>=argc)throw runtime_error("missing value");return string(argv[i]);};
            if(a=="--scan-seconds"){p.scan_seconds=stoi(arg());if(p.scan_seconds<5||p.scan_seconds>3600)throw runtime_error("scan range 5–3600");}
            else if(a=="--retry-seconds"){p.retry_seconds=stoi(arg());if(p.retry_seconds<60||p.retry_seconds>3600)throw runtime_error("retry range 60–3600");}
            else if(a=="--no-scan")p.scan=false;
            else if(a=="--no-connect")p.connect=false;
            else if(a=="--once")once=true;
            else if(a=="--status")status=arg();
            else if(a=="--socket")sock=arg();
            else throw runtime_error("unknown option");
        }
    }catch(const exception& e){cerr<<e.what()<<'\n';return 2;}
    long long last_delta=boot_seconds()-active_seconds();
    long long ready=active_seconds()+(once?0:15);
    cerr<<"MGU AutoConnect 0.1.0: scan="<<(p.scan?p.scan_seconds:0)<<"s retry="<<(p.connect?p.retry_seconds:0)<<"s\n";
    do {
        long long now=active_seconds();auto delta=boot_seconds()-now;
        // Suspend advances BOOTTIME but not MONOTONIC. Wait for stock Wi-Fi
        // after resume, and respect the built-in uplink's sleep marker.
        if(delta>last_delta+2)ready=now+15;
        last_delta=delta;
        if(access("/run/mgu-uplink-sleep",F_OK)==0)ready=now+15;
        if(now>=ready){
            try{
                auto raw=read_status(status);if(!raw.empty()){
                    auto msg=p.decide(parse(raw),now);
                    if(!msg.empty()){
                        bool ok=request(sock,msg);
                        cerr<<(msg.find("wifi-connect")!=string::npos?"connect":"scan")<<(ok?" accepted":" not accepted")<<'\n';
                        if(once&&!ok)return 1;
                    }
                }
            }catch(const exception&){/* malformed or transient status: no action */}
        }
        if(!once)this_thread::sleep_for(seconds(1));
    }while(!once);
    return 0;
}
#endif
