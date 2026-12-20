// CI-only AVB stand-in. Deliver a real H.264 frame over the callback ABI.
#include <stdint.h>
#include <stdio.h>
#include <string.h>
struct Packet { uint32_t bytes; void *data; };
static unsigned char frame[256*1024];
void *ias_avbbridge_create_receiver(const char *id, const char *stream) {
    if(strncmp(id,"virtual.view.",13) || strcmp(stream,"media_transport.avb_streaming.1")) return NULL;
    return frame;
}
int ias_avbbridge_register_H264_cb(void *h, void (*receive)(void*,const struct Packet*,void*),void *ctx) {
    FILE *f=fopen("/sample.h264","rb");
    if(!f) return 1;
    struct Packet p={fread(frame,1,sizeof(frame),f),frame};
    fclose(f);
    if(!p.bytes || p.bytes==sizeof(frame)) return 1;
    receive(h,&p,ctx);
    return 0;
}
void ias_avbbridge_destroy_receiver(void *h) { (void)h; }
