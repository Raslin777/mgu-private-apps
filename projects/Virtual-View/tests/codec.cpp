// Compare the stock and patched pinned codec using the same non-IDR picture.
#include "../native/picture.h"
#include <cstdio>
#include <cstring>
#undef NDEBUG
#include <cassert>
static unsigned char input[262144], reference[1280*480*3/2];
int main(int argc,char**) {
    FILE *f=fopen("intra.h264","rb");assert(f);
    int n=int(fread(input,1,sizeof(input),f));fclose(f);
    ISVCDecoder *decoder=nullptr;
    SDecodingParam cfg{};
    cfg.sVideoProperty.eVideoBsType=VIDEO_BITSTREAM_AVC;
    cfg.eEcActiveIdc=ERROR_CON_DISABLE;
    assert(!WelsCreateDecoder(&decoder) && !decoder->Initialize(&cfg));
    unsigned char *planes[3]={}; SBufferInfo out{};
    int rc=decodePicture(decoder,input,n,planes,out);
    fprintf(stderr,"OpenH264 %s status=%x picture=%d\n",argc==1?"stock":"patched",rc,out.iBufferStatus);
    if(argc==1) {
        assert((rc & dsRefLost) && !out.iBufferStatus);
    } else {
        assert(!rc && out.iBufferStatus==1);
        const auto &fmt=out.UsrData.sSystemBuffer;
        assert(fmt.iWidth==1280 && fmt.iHeight==480 && fmt.iFormat==videoFormatI420);
        f=fopen("reference.yuv","rb");assert(f);
        assert(fread(reference,1,sizeof(reference),f)==sizeof(reference));fclose(f);
        int at=0;
        for(int plane=0;plane<3;plane++) {
            int w=plane?640:1280, h=plane?240:480;
            for(int row=0;row<h;row++,at+=w)
                assert(!memcmp(reference+at,planes[plane]+row*fmt.iStride[plane?1:0],w));
        }
        puts("PASS all non-IDR I picture pixels match FFmpeg");
    }
    decoder->Uninitialize();WelsDestroyDecoder(decoder);
}
