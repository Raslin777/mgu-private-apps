#define UNIT_TEST
#include "main.cpp"
#include <cassert>
static Json fixture(string link="idle",string saved=R"(["Pixel","Other"])",string enabled="true",string paused="carplay",string backend="car-supplicant"){
    return parse("{\"wifi\":{\"link\":\""+link+"\",\"saved\":"+saved+",\"enabled\":"+enabled+",\"paused\":\""+paused+"\",\"backend\":\""+backend+"\"}}");
}
int main(){
    Policy p;
    assert(p.decide(fixture(),0)==R"({"op":"wifi-connect","ssid":"Pixel"})" "\n");
    assert(p.decide(fixture("connecting"),5).empty());
    assert(p.decide(fixture(),10).empty());
    assert(p.decide(fixture(),12)==R"({"op":"wifi-scan"})" "\n");
    assert(p.decide(fixture(),16).empty());
    assert(p.decide(fixture(),17)==R"({"op":"wifi-scan"})" "\n");
    assert(p.decide(fixture(),60)==R"({"op":"wifi-connect","ssid":"Other"})" "\n");
    assert(p.decide(fixture("online"),64).empty());
    assert(p.decide(fixture("online"),65)==R"({"op":"wifi-scan"})" "\n");
    assert(p.decide(fixture("connected"),70)==R"({"op":"wifi-scan"})" "\n");
    assert(p.decide(fixture("online"),125)==R"({"op":"wifi-scan"})" "\n");
    for(auto link:{"off","unavailable","failed","connecting","unknown"}){Policy q;assert(q.decide(fixture(link),0).empty());}
    {Policy q;assert(q.decide(fixture("idle","[]"),0)==R"({"op":"wifi-scan"})" "\n");}
    {Policy q;assert(q.decide(fixture("idle","[]","false"),0).empty());}
    {Policy q;assert(q.decide(fixture("idle","[]","true","something-else"),0).empty());}
    {Policy q;assert(q.decide(fixture("idle","[]","true","carplay","unknown"),0).empty());}
    {Policy q;q.scan=false;assert(q.decide(fixture("online"),0).empty());}
    {Policy q;q.connect=false;assert(q.decide(fixture(),0)==R"({"op":"wifi-scan"})" "\n");}
    {Policy q;assert(q.decide(fixture("idle",R"(["a\"b\\c\u2603"])"),0)==R"({"op":"wifi-connect","ssid":"a\"b\\c\u2603"})" "\n");}
    for(auto raw:{"{","{ \"wifi\":",R"({"wifi":{"enabled":true},"wifi":{}})",R"({"bad":"\q"})"}){
        bool failed=false;try{parse(raw);}catch(...){failed=true;}assert(failed);
    }
    cout<<"Policy tests passed\n";
}
