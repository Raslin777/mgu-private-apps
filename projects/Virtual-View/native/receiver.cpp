// Virtual View camera image receiver, MIT. Fixed local AVB stream only.
// One request carries one image. No files from clients and no network listeners.
#include "picture.h"
#include <arpa/inet.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <sys/time.h>
#include <dlfcn.h>
#include <unistd.h>
#include <signal.h>
#include <time.h>
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

using U = unsigned char;
static constexpr int limit = 2*1024*1024, maxW=960, maxH=512;
static int64_t ms() {
    timespec t{}; clock_gettime(CLOCK_MONOTONIC,&t);
    return int64_t(t.tv_sec)*1000+t.tv_nsec/1000000;
}
static bool sendAll(int fd, const U *p, int bytes) {
    while (bytes>0) {
        ssize_t n=send(fd,p,bytes,MSG_NOSIGNAL);
        if (n<0 && errno==EINTR) continue;
        if (n<=0) return false;
        bytes-=n; p+=n;
    }
    return true;
}
static bool header(int fd, int w, int h, uint32_t seq) {
    uint32_t v[3]={htonl(0x56563501),htonl(uint32_t(w)<<16 | uint32_t(h)),htonl(seq)};
    return sendAll(fd,(const U*)v,12);
}
static bool fail(int fd,int code) {header(fd,0,0,code);return false;}
static U sat(int a) {return a<0?0:a>255?255:U(a);}
static uint16_t be(const U *p) {return uint16_t(p[0])*256+p[1];}

#include "view_mode.h"
#include "intel.h"

struct Decoder {
    IntelDecoder intel;
    bool hardware=false;
    ISVCDecoder *codec=nullptr;
    U pixels[maxW*maxH*4], unit[limit], held[limit];
    int used=0,w=0,h=0,seq=0;
    static constexpr int fresh=220; // ms
    int heldSize=0;              // one complete picture, not decoded yet
    bool heldAlone=false;
    int64_t heldAt=0;            // when it arrived
    bool waiting=false;          // Intel has a picture that is not converted yet
    bool waitingAlone=false;
    int64_t waitingAt=0;
    int good=0;                  // Intel pictures since the last failure
    bool want=true;              // the client waits for a picture
    bool shownAlone=false;       // the last picture depends on no other one
    int errors=0,errorsTotal=0;  // Intel failures in a row, and in this session
    int64_t stamp=0;
    bool tagged=false, refused=false;
    bool broken=false, haveSeq=false, hasSlice=false, resetCodec=false;
    U fu=0;
    int fault=13;
    uint16_t nextSeq=0;
    uint32_t timestamp=0;
    bool start() {
        hardware=intel.openDevice();
        return hardware || software();
    }
    bool software() {
        intel.shutdown();
        hardware=false;
        stop();
        SDecodingParam cfg{};
        cfg.sVideoProperty.eVideoBsType=VIDEO_BITSTREAM_AVC;
        cfg.eEcActiveIdc=ERROR_CON_DISABLE;
        return WelsCreateDecoder(&codec)==0 && codec && codec->Initialize(&cfg)==0;
    }
    void stop() {
        if (codec) {codec->Uninitialize();WelsDestroyDecoder(codec);}
        codec=nullptr;
    }
    ~Decoder() {stop();}
    void discard() {
        settle();
        broken=true;resetCodec=true;fault=14;
        // A complete picture that depends on no other one stays valid.
        if(!shownAlone) {stamp=0;w=h=0;}
        if(!waitingAlone) waiting=false;
    }
    void finish() {
        if (broken || fu) discard();
        else if (hasSlice) hold(unit,used);
        used=0;fu=0;broken=false;hasSlice=false;
    }
    // Check every picture at once. OpenH264 decodes one when nothing newer is
    // queued and the client waits, so it skips pictures here instead of losing
    // packets. Intel is fast enough to see them all.
    void hold(const U *data,int n) {
        if (n<=0 || n>limit || refused) return;
        const auto mode=view_mode::inspect(data,n);
        // Earlier cameras can lack this extension. Once seen, every
        // displayed access unit must carry its own matching mode.
        if (mode==view_mode::Mode::Free3D) tagged=true;
        if (mode==view_mode::Mode::Reject || (tagged && mode!=view_mode::Mode::Free3D)) {
            refused=true;
            heldSize=0;waiting=false;
            return;
        }
        const bool alone=view_mode::content(data,n).alone();
        if(heldSize && (hardware || !alone)) decodeHeld();
        else if(heldSize) resetCodec=true; // OpenH264 refuses a picture after a gap.
        memcpy(held,data,n);
        heldSize=n;heldAlone=alone;heldAt=ms();
    }
    void decodeHeld() {
        const int n=heldSize;
        heldSize=0;
        if(n) decode(held,n);
    }
    void settle() {
        // A picture that waited too long for a request is not worth decoding.
        // Time spent decoding does not count, or a slow decoder shows nothing.
        if(heldSize && !hardware && heldAlone && ms()-heldAt>=fresh) {heldSize=0;resetCodec=true;}
        if(hardware || !heldAlone || want) decodeHeld();
        present();
    }
    void present() {
        if(!want || !waiting) return;
        waiting=false;
        const auto &out=intel.output;
        render(out.Info.CropW,out.Info.CropH,out.Data.Y,out.Data.UV,out.Data.UV+1,
               out.Data.Pitch,out.Data.Pitch,2,waitingAlone,waitingAt);
    }
    bool intelPicture(const U *data,int n,bool alone) {
        auto result=intel.decode(data,n,alone);
        if(result==IntelDecoder::Failed) return false;
        if(result==IntelDecoder::Waiting) {fault=16;return true;}
        errors=0;
        if(++good>300) errorsTotal=0;
        waiting=true;waitingAlone=alone;waitingAt=ms();
        return true;
    }
    void decode(const U *data,int n) {
        const auto content=view_mode::content(data,n);
        const bool alone=content.alone();
        if(resetCodec) {
            // Nothing can start on a predicted picture.
            if(content.slices && !content.intra) {fault=15;return;}
            // Intel takes the next stand-alone picture as it is.
            if(!(hardware && (alone || intel.newSession())) && !software()){fault=1;return;}
            resetCodec=false;
        }
        if(hardware) {
            waiting=false;
            if(intelPicture(data,n,alone)) return;
            good=0;
            // Never publish the previous GPU picture. Try the same validated
            // picture in a new Intel session before giving up on the hardware.
            stamp=0;w=h=0;
            while(++errors<3 && ++errorsTotal<12) {
                fprintf(stderr,"Virtual View: Intel decoder step %d status %d\n",intel.step,intel.status);
                if(!intel.newSession()) break;
                if(!alone) {resetCodec=true;fault=15;return;}
                if(intelPicture(data,n,alone)) return;
            }
            fprintf(stderr,"Virtual View: OpenH264 after Intel step %d status %d\n",intel.step,intel.status);
            if(!software()){fault=1;resetCodec=true;return;}
        }
        U *yuv[3]={}; SBufferInfo out{};
        const int rc=decodePicture(codec,data,n,yuv,out);
        fault=6;
        if(rc!=dsErrorFree) {
            fault=(rc&dsRefLost)?15:(rc&dsNoParamSets)?16:4;
            resetCodec=true;w=h=0;stamp=0;return;
        }
        if(out.iBufferStatus!=1) return;
        auto &fmt=out.UsrData.sSystemBuffer;
        int a=fmt.iWidth,b=fmt.iHeight;
        if (a<16 || b<16 || a>4096 || b>2160 || !yuv[0] || !yuv[1] || !yuv[2] ||
            fmt.iStride[0]<a || fmt.iStride[1]<(a+1)/2 || fmt.iFormat!=videoFormatI420) return;
        render(a,b,yuv[0],yuv[1],yuv[2],fmt.iStride[0],fmt.iStride[1],1,alone,ms());
    }
    void render(int a,int b,const U *luma,const U *cb,const U *cr,int pitch,int chromaPitch,int step,
                bool alone,int64_t at) {
        if(!want) return; // Convert only what the client will show.
        w=a;h=b;
        if(w>maxW){h=h*maxW/w; w=maxW;}
        if(h>maxH){w=w*maxH/h; h=maxH;}
        if (!w || !h) return;
        int column[maxW];
        for (int i=0;i<w;i++) column[i]=i*a/w;
        for (int j=0;j<h;j++) {
            const int sy=j*b/h;
            const U *row=luma+sy*pitch, *blue=cb+sy/2*chromaPitch, *red=cr+sy/2*chromaPitch;
            U *p=pixels+4*j*w;
            int pair=-1,r=0,g=0,l=0;
            for (int i=0;i<w;i++,p+=4) {
                const int sx=column[i];
                if(sx/2!=pair) {
                    pair=sx/2;
                    const int u=int(blue[pair*step])-128, v=int(red[pair*step])-128;
                    r=409*v; g=-100*u-208*v; l=516*u;
                }
                const int y=298*(int(row[sx])-16)+128;
                p[0]=sat((y+r)>>8); p[1]=sat((y+g)>>8); p[2]=sat((y+l)>>8); p[3]=255;
            }
        }
        stamp=at;seq++;shownAlone=alone;
    }
    // The picture number has 20 bits. Above it the app finds why Intel is not
    // in use: 4 bits for the step, 8 for the SDK's status. Older apps read the
    // whole value as a number that only grows.
    uint32_t tag() const {
        const int code=intel.status<0?-intel.status:intel.status;
        const uint32_t why=hardware?0:uint32_t(intel.step&15)<<8|uint32_t(code&255);
        return why<<20|((uint32_t(seq)-1)%0xfffff+1);
    }
    bool picture(int fd) {
        return w && h && header(fd,w,h,tag()) && sendAll(fd,pixels,w*h*4);
    }
    void append(const U *p,int n) {
        if(n<=0 || n>limit-used) {broken=true;return;}
        memcpy(unit+used,p,n); used+=n;
    }
    void nal(const U *p,int n) {
        static const U start[]={0,0,0,1};
        int type=p[0]&31;
        if((p[0]&128) || !type || type>23) {broken=true;return;}
        if(type==1 || type==5) hasSlice=true;
        append(start,4); append(p,n);
    }
    void packet(const U *p,int n) {take(p,n);settle();}
    void take(const U *p,int n) {
        if (n<1 || n>limit) return;
        // Some bridge versions deliver a complete start-code-prefixed access unit.
        if(n>=4 && !p[0] && !p[1] && (p[2]==1 || (!p[2]&&p[3]==1))) {
            hold(p,n);return;
        }
        // RFC 6184 non-interleaved RTP. Incomplete access units are discarded.
        if (n<13 || (p[0]&0xc0)!=0x80) return;
        int offset=12+4*(p[0]&15);
        if(p[0]&16) {
            if(offset+4>n) return;
            offset+=4+4*be(p+offset+2);
        }
        if(p[0]&32) {if(!p[n-1]) return; n-=p[n-1];}
        if(offset>=n) return;
        uint32_t ts; memcpy(&ts,p+4,4);
        auto sn=be(p+2);
        if(haveSeq && ts==timestamp && uint16_t(sn+1)==nextSeq) return;
        const bool gap=haveSeq && nextSeq!=sn;
        if(gap) discard();
        // A continuous timestamp transition closes an unmarked picture.
        // On loss neither side of the boundary is known to be complete.
        if(haveSeq && ts!=timestamp) finish();
        if(gap) broken=true;
        haveSeq=true; nextSeq=uint16_t(sn+1);timestamp=ts;
        bool mark=p[1]&128;
        p+=offset;n-=offset;
        int kind=p[0]&31;
        if ((p[0]&128) || (fu && kind!=28)) broken=true;
        bool priorSlice=hasSlice;
        hasSlice=false;
        if(kind>=1 && kind<=23) nal(p,n);
        else if(kind==24) {
            int at=1;
            while(at+2<=n) {
                int count=be(p+at);at+=2;
                if(count<1 || count>n-at){broken=true;break;}
                nal(p+at,count);at+=count;
            }
            if(at!=n || at==1) broken=true;
        } else if(kind==28 && n>=3) {
            U first=(p[0]&224)|(p[1]&31);
            bool begin=p[1]&128,end=p[1]&64;
            if(begin) {
                if(fu || end) broken=true;
                fu=first;nal(&first,1);
            } else if(!fu || fu!=first) broken=true;
            append(p+2,n-2);
            if(end) {
                hasSlice=(first&31)==1 || (first&31)==5;
                fu=0;
            } else hasSlice=false;
        } else broken=true;
        bool completedSlice=hasSlice;
        hasSlice|=priorSlice;
        if(broken) discard();
        if(mark && completedSlice && !fu) finish();
    }
};

// The bridge calls back on a media thread. Do not wait, allocate or decode there.
struct Packet { uint32_t bytes; void *data; };
struct Queue {int fd;};
static void receive(void*,const Packet *pkt,void *arg) {
    if(!pkt || !pkt->data || !pkt->bytes || pkt->bytes>limit) return;
    send(static_cast<Queue*>(arg)->fd,pkt->data,pkt->bytes,MSG_DONTWAIT|MSG_NOSIGNAL);
}
struct Bridge {
    void *handle=nullptr;
    void (*release)(void*)=nullptr;
    int q[2]={-1,-1};
    Queue sink{-1};
    int join() {
        auto lib=dlopen("libias-media_transport-avb_ufipc_bridge.so.1",RTLD_NOW|RTLD_LOCAL);
        if(!lib) return 2;
        using Create=void *(*)(const char*,const char*);
        using Register=int (*)(void*,decltype(&receive),void*);
        auto create=(Create)dlsym(lib,"ias_avbbridge_create_receiver");
        auto subscribe=(Register)dlsym(lib,"ias_avbbridge_register_H264_cb");
        release=(void(*)(void*))dlsym(lib,"ias_avbbridge_destroy_receiver");
        if(!create || !subscribe || !release) return 2;
        if(socketpair(AF_UNIX,SOCK_SEQPACKET|SOCK_CLOEXEC,0,q)) return 3;
        int size=limit;
        setsockopt(q[1],SOL_SOCKET,SO_SNDBUF,&size,sizeof(size));
        sink.fd=q[1];
        char id[48];snprintf(id,sizeof(id),"virtual.view.%d",int(getpid()));
        handle=create(id,"media_transport.avb_streaming.1");
        if(!handle) return 3;
        if(subscribe(handle,receive,&sink)!=0) return 12;
        return 0;
    }
    ~Bridge() {
        if (handle) release(handle);
        for(int f:q) if(f>=0) close(f);
    }
};
// Bound inactivity between requests and replies, regardless of session age.
struct IdleWatch {
    int64_t deadline;
    explicit IdleWatch(int64_t now):deadline(now+6500) {}
    void requested(int64_t now) { deadline=now+2400; }
    void delivered(int64_t now) { deadline=now+1800; }
    bool expired(int64_t now) const { return now>deadline; }
};
static U packet[limit];
// Camera resources exist only in the isolated worker for one live view.
static void streamVideo(int fd) {
    timeval timeout{2,0};
    setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&timeout,sizeof(timeout));
    setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&timeout,sizeof(timeout));
    if(!header(fd,0,0,100)) return;
    static Decoder d;
    if(!d.start()) {fail(fd,1);return;}
    if(!header(fd,0,0,101)) return;
    Bridge b;
    int err=b.join();if(err){fail(fd,err);return;}
    if(!header(fd,0,0,102)) return;
    int last=0,reported=0;
    bool want=true,received=false;
    IdleWatch idle(ms());
    for(;;) {
        if(idle.expired(ms())) {
            if (want) fail(fd,received?d.fault:5);
            return;
        }
        pollfd fds[]={{fd,POLLIN,0},{b.q[0],POLLIN,0}};
        int n=poll(fds,2,100);
        if(n<0 && errno==EINTR) continue;
        if(n<0 || (fds[0].revents & (POLLERR|POLLHUP|POLLNVAL))) return;
        if(fds[0].revents&POLLIN) {
            char op;
            if(recv(fd,&op,1,0)!=1 || op!='N' || want) return;
            want=d.want=true;idle.requested(ms());
            d.settle(); // The newest picture may be here already.
        }
        if(fds[1].revents&POLLIN) {
            // Empty the queue first, then decode the newest complete picture.
            // Stop early once there is one to show, or a decoder that is
            // slower than the camera would never get to show it.
            for(int k=0;k<4096 && !d.refused && !(want && (d.waiting || d.seq!=last));k++) {
                int len=int(recv(b.q[0],packet,limit,k?MSG_DONTWAIT:0));
                if(len<0 && k && (errno==EAGAIN || errno==EINTR)) break;
                if(len<=0) return;
                if(!received && !header(fd,0,0,103)) return;
                received=true;d.take(packet,len);
            }
            if (d.refused) {fail(fd,8);return;}
            d.settle();
        }
        if(want && d.w && d.seq!=last && ms()-d.stamp<Decoder::fresh) {
            int backend=d.hardware?104:105;
            if(backend!=reported && !header(fd,0,0,backend)) return;
            reported=backend;
            if(!d.picture(fd)) return;
            want=d.want=false; last=d.seq; idle.delivered(ms());
        }
    }
}

#ifndef VV_TEST
// systemd opens only this app's registration read-only on fd 0. The receiver
// has no access to MainApp's private directory. Never trust a replaced file.
static int registration(struct stat &st) {
    if(fstat(STDIN_FILENO,&st) || !S_ISREG(st.st_mode) || !st.st_nlink) return 9;
    if(st.st_nlink!=1 || (st.st_uid!=12201 && st.st_uid!=0) || (st.st_mode&S_IWOTH) ||
        ((st.st_mode&S_IWGRP) && st.st_gid!=12201 && st.st_gid!=0)) return 10;
    return st.st_size>0 && st.st_size<=65536 ? 0 : 11;
}
static int identityError(int fd) {
    struct ucred cred{}; socklen_t size=sizeof(cred);
    if(getsockopt(fd,SOL_SOCKET,SO_PEERCRED,&cred,&size) || size!=sizeof(cred) || cred.uid<12203) return 7;
    struct stat before{},after{};
    int error=registration(before);
    if(error) return error;
    char data[65537]={};
    ssize_t n;
    do { n=pread(STDIN_FILENO,data,sizeof(data),0); } while(n<0 && errno==EINTR);
    if(n<0) return 10;
    if((error=registration(after))) return error;
    if(n!=before.st_size || n!=after.st_size || before.st_ctim.tv_sec!=after.st_ctim.tv_sec ||
       before.st_ctim.tv_nsec!=after.st_ctim.tv_nsec || memchr(data,0,n)) return 11;
    const char *k=strstr(data,"\"userId\"");
    unsigned uid=0; char delim=0;
    if(!k || sscanf(k+8," : %u %c",&uid,&delim)!=2 || (delim!=',' && delim!='}')) return 11;
    return uid==cred.uid ? 0 : 7;
}
// An autostart client may stay connected while a screen client starts.
// Poll the idle sockets together. Keep the single decoder out of this process.
static constexpr int maxIdle=8;
static bool workerActive(pid_t &worker) {
    if(worker<=0) return false;
    int status=0;
    pid_t result;
    do { result=waitpid(worker,&status,WNOHANG); } while(result<0 && errno==EINTR);
    if(!result) return true;
    if(result<0 || !WIFEXITED(status) || WEXITSTATUS(status))
        fprintf(stderr,"Virtual View: video worker ended unexpectedly (%d)\n",status);
    worker=0;
    return false;
}
int main() {
    pollfd fds[maxIdle+1];
    int64_t expires[maxIdle+1]={};
    for(auto &f:fds) f={-1,POLLIN,0};
    fds[0].fd=3;
    pid_t worker=0;
    int64_t last=ms();
    fprintf(stderr,"Virtual View: receiver listening on inherited socket\n");
    for(;;) {
        const int64_t now=ms();
        int freeSlot=0;
        int wait=workerActive(worker)?250:45000;
        for(int i=1;i<=maxIdle;i++) {
            if(fds[i].fd>=0 && now>=expires[i]) {
                close(fds[i].fd);
                fds[i].fd=-1;
            }
            if(fds[i].fd<0) freeSlot=i;
            else if(expires[i]-now<wait) wait=int(expires[i]-now);
        }
        fds[0].events=freeSlot?POLLIN:0;
        const int n=poll(fds,maxIdle+1,wait);
        if(n<0 && errno==EINTR) continue;
        if(n<0 || (fds[0].revents&(POLLERR|POLLHUP|POLLNVAL))) {
            fprintf(stderr,"Virtual View: inherited listener unavailable (%d)\n",fds[0].revents);
            return 1;
        }
        if(!n && !worker && ms()-last>=45000) {
            bool idle=false;
            for(int i=1;i<=maxIdle;i++) if(fds[i].fd>=0) idle=true;
            if(!idle) return 0;
        }
        if(freeSlot && (fds[0].revents&POLLIN)) {
            const int fd=accept(3,nullptr,nullptr);
            if(fd<0 && errno!=EINTR && errno!=EAGAIN) {perror("Virtual View accept");return 1;}
            if(fd>=0) {
                fds[freeSlot].fd=fd;
                expires[freeSlot]=ms()+2000;
                last=ms();
                // Bound a stalled reader's effect on other control sockets.
                timeval timeout{0,50000};
                setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&timeout,sizeof(timeout));
            }
        }
        for(int i=1;i<=maxIdle;i++) {
            const int fd=fds[i].fd;
            if(fd<0 || !fds[i].revents) continue;
            char op=0;
            if((fds[i].revents&POLLIN) && recv(fd,&op,1,MSG_DONTWAIT)==1 && (op=='H' || op=='V')) {
                last=ms();
                const int error=identityError(fd);
                if(error) {
                    fail(fd,error);
                    // Store updates can replace the file atomically. Let the
                    // listener activate us again with the new registration.
                    if(error==9 && !workerActive(worker)) return 0;
                } else if(op=='H') {
                    if(header(fd,0,0,106)) {
                        expires[i]=ms()+30000;
                        continue;
                    }
                } else if(workerActive(worker)) {
                    fail(fd,17);
                } else {
                    worker=fork();
                    if(!worker) {
                        // Never inherit another client's standby connection.
                        for(const auto &s:fds) if(s.fd>=0 && s.fd!=fd) close(s.fd);
                        close(STDIN_FILENO);
                        streamVideo(fd);
                        close(fd);
                        return 0;
                    }
                    if(worker<0) {perror("Virtual View fork");worker=0;fail(fd,0);}
                }
            }
            close(fd);
            fds[i].fd=-1;
        }
    }
}
#else
int main() {streamVideo(3);return 0;}
#endif
