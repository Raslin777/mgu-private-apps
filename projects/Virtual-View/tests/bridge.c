// CI-only AVB stand-in. Deliver a real H.264 frame over the callback ABI.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <pthread.h>
#include <unistd.h>
struct Packet { uint32_t bytes; void *data; };
static unsigned char frame[256*1024];
// The receiver shows the newest picture. Send the second one after the first.
static struct { void (*receive)(void*,const struct Packet*,void*); void *h,*ctx; struct Packet p; } later;
static void *second(void *arg) {
    (void)arg;usleep(300000);later.receive(later.h,&later.p,later.ctx);return NULL;
}
void *ias_avbbridge_create_receiver(const char *id, const char *stream) {
    if(strncmp(id,"virtual.view.",13) || strcmp(stream,"media_transport.avb_streaming.1")) return NULL;
    const char *mode=getenv("VV_FIXTURE");
    if(mode && !strcmp(mode,"standby")) {
        FILE *marker=fopen("/dev/shm/video-started","w");
        if(!marker) return NULL;
        fclose(marker);
    }
    return frame;
}
int ias_avbbridge_register_H264_cb(void *h, void (*receive)(void*,const struct Packet*,void*),void *ctx) {
    const char *mode=getenv("VV_FIXTURE");
    if(mode && (!strcmp(mode,"rtp") || !strcmp(mode,"intel-rtp"))) {
        FILE *rtp=fopen("/rtp.bin","rb");
        if(!rtp) return 1;
        unsigned char size[2];
        while(fread(size,1,2,rtp)==2) {
            struct Packet p={size[0]*256u+size[1],frame};
            if(fread(frame,1,p.bytes,rtp)!=p.bytes){fclose(rtp);return 1;}
            receive(h,&p,ctx);
        }
        fclose(rtp);
        return 0;
    }
    FILE *f=fopen("/sample.h264","rb");
    if(!f) return 1;
    struct Packet p={fread(frame,1,sizeof(frame),f),frame};
    fclose(f);
    if(!p.bytes || p.bytes==sizeof(frame)) return 1;
    if(mode && (!strcmp(mode,"intel-3d") || !strcmp(mode,"intel-side") || !strcmp(mode,"switch"))) {
        unsigned char tag[]={0,0,0,1,6,5,20,
            0xb6,0x2c,0x66,0x63,0x35,0x62,0x42,0x6c,0xfb,0x62,0x5e,0xf1,0x45,0xd3,0x41,0x53,
            1,1,2,10,128};
        if(!strcmp(mode,"intel-side")){tag[24]=51;tag[25]=50;}
        if(p.bytes>sizeof(frame)-sizeof(tag)) return 1;
        memmove(frame+sizeof(tag),frame,p.bytes);
        memcpy(frame,tag,sizeof(tag));
        p.bytes+=sizeof(tag);
    }
    receive(h,&p,ctx);
    if(mode && !strcmp(mode,"switch")) {
        pthread_t t;
        later.receive=receive;later.h=h;later.ctx=ctx;later.p=p;
        if(pthread_create(&t,NULL,second,NULL)) return 1;
        pthread_detach(t);
    }
    if(mode && !strcmp(mode,"fail-empty")) for(int i=0;i<10;i++) receive(h,&p,ctx);
    return 0;
}
void ias_avbbridge_destroy_receiver(void *h) { (void)h; }
