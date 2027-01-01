// Linux integration fixture. Simulates the Media SDK ABI, never shipped.
// The distinct chroma channels prove which decoder supplied the RGBA image.
#include "../native/mfx/mfxvideo.h"
#include <assert.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
static int handle,calls,active,decode,vpp,busy,notices,taken;
static mfxFrameSurface1 **surfaces;
static int mode(const char *name){return !strcmp(getenv("VV_FIXTURE"),name);}
void *vaGetDisplayDRM(int fd){assert(fd>=0);return &handle;}
int vaInitialize(void *d,int *major,int *minor){
    assert(d==&handle);*major=1;*minor=0;active=1;return 0;
}
int vaTerminate(void *d){
    assert(d==&handle && active && !decode && !vpp);
    active=0;return 0;
}
mfxStatus MFXInit(mfxIMPL impl,mfxVersion *ver,mfxSession *s){
    assert(active && impl==(MFX_IMPL_HARDWARE|MFX_IMPL_VIA_VAAPI));
    assert(ver->Major==1 && ver->Minor==24);
    if(mode("fail-init")) return MFX_ERR_UNSUPPORTED;
    *s=(mfxSession)&handle;return MFX_ERR_NONE;
}
mfxStatus MFXClose(mfxSession s){
    assert(s && !decode && !vpp);return MFX_ERR_NONE;
}
mfxStatus MFXVideoCORE_SetHandle(mfxSession s,mfxHandleType type,mfxHDL h){
    assert(s && type==MFX_HANDLE_VA_DISPLAY && h==&handle);return MFX_ERR_NONE;
}
mfxStatus MFXVideoDECODE_DecodeHeader(mfxSession s,mfxBitstream *bs,mfxVideoParam *p){
    assert(!mode("intel-side") && s && p->mfx.CodecId==MFX_CODEC_AVC && bs->DataFlag==MFX_BITSTREAM_COMPLETE_FRAME);
    assert(bs->DataLength && !bs->DataOffset);
    bs->DataOffset=10;
    mfxFrameInfo *f=&p->mfx.FrameInfo;
    f->Width=f->CropW=960;f->Height=f->CropH=720;
    if(mode("intel-rtp")){f->Width=f->CropW=1280;f->Height=f->CropH=480;}
    f->FourCC=MFX_FOURCC_NV12;f->ChromaFormat=MFX_CHROMAFORMAT_YUV420;
    f->PicStruct=MFX_PICSTRUCT_PROGRESSIVE;
    return MFX_ERR_NONE;
}
mfxStatus MFXVideoDECODE_QueryIOSurf(mfxSession s,mfxVideoParam *p,mfxFrameAllocRequest *r){
    assert(s && p->AsyncDepth==1 && p->mfx.DecodedOrder && p->IOPattern==MFX_IOPATTERN_OUT_OPAQUE_MEMORY);
    r->NumFrameSuggested=mode("fail-pool")?255:4;
    r->Type=17;return MFX_ERR_NONE;
}
mfxStatus MFXVideoVPP_QueryIOSurf(mfxSession s,mfxVideoParam *p,mfxFrameAllocRequest r[2]){
    assert(s && p->IOPattern==(MFX_IOPATTERN_IN_OPAQUE_MEMORY|MFX_IOPATTERN_OUT_SYSTEM_MEMORY));
    assert(p->vpp.In.FrameRateExtN && p->vpp.Out.FrameRateExtN==p->vpp.In.FrameRateExtN);
    r[0].NumFrameSuggested=2;r[1].NumFrameMin=1;return MFX_ERR_NONE;
}
mfxStatus MFXVideoDECODE_Init(mfxSession s,mfxVideoParam *p){
    assert(s && p->NumExtParam==1 && !decode);
    mfxExtOpaqueSurfaceAlloc *a=(void*)p->ExtParam[0];
    assert(a->Header.BufferId==MFX_EXTBUFF_OPAQUE_SURFACE_ALLOCATION);
    assert(a->Out.NumSurface==6 && a->Out.Type==17);
    surfaces=a->Out.Surfaces;
    decode=1;return MFX_ERR_NONE;
}
mfxStatus MFXVideoVPP_Init(mfxSession s,mfxVideoParam *p){
    assert(s && decode && !vpp);
    mfxExtOpaqueSurfaceAlloc *a=(void*)p->ExtParam[0];
    assert(a->In.Surfaces==surfaces && a->In.NumSurface==6);
    vpp=1;return MFX_ERR_NONE;
}
mfxStatus MFXVideoDECODE_DecodeFrameAsync(mfxSession s,mfxBitstream *bs,mfxFrameSurface1 *work,
                                          mfxFrameSurface1 **out,mfxSyncPoint *task){
    assert(s && decode && vpp && work && !bs->DataOffset && bs->DataLength);
    if(mode("intel-busy") && !busy++)return MFX_WRN_DEVICE_BUSY;
    if(mode("fail-busy"))return MFX_WRN_DEVICE_BUSY;
    if(mode("switch") && calls++)return MFX_ERR_DEVICE_LOST;
    if(mode("fail-empty"))return MFX_ERR_MORE_DATA;
    // A repeated SPS: a notice, no picture, and the input stays.
    if(mode("intel-notice") && ++notices%2)return MFX_WRN_VIDEO_PARAM_CHANGED;
    // One failure heals in a new session.
    if(mode("intel-once") && !calls++)return MFX_ERR_DEVICE_FAILED;
    *out=work;*task=(mfxSyncPoint)&handle;
    work->Data.TimeStamp=mode("fail-old")?0:bs->TimeStamp;
    // The references of an I picture are missing when no IDR came before it.
    work->Data.Corrupted=mode("fail-bad")?2:mode("intel-noidr")?0x30:0;
    return MFX_ERR_NONE;
}
mfxStatus MFXVideoCORE_SyncOperation(mfxSession s,mfxSyncPoint task,mfxU32 timeout){
    assert(s && task && timeout && timeout<=100);
    if(mode("intel-late") && ++taken%3)return MFX_WRN_IN_EXECUTION;
    return mode("fail-sync")?MFX_WRN_IN_EXECUTION:MFX_ERR_NONE;
}
mfxStatus MFXVideoVPP_RunFrameVPPAsync(mfxSession s,mfxFrameSurface1 *in,mfxFrameSurface1 *out,
                                       mfxExtVppAuxData *aux,mfxSyncPoint *task){
    assert(s && in && vpp && !aux && out->Data.Pitch==960 && out->Info.FourCC==MFX_FOURCC_NV12);
    if(mode("fail-vpp"))return MFX_ERR_DEVICE_FAILED;
    if(mode("intel-busy") && busy++<9)return MFX_WRN_DEVICE_BUSY;
    int plane=out->Data.Pitch*out->Info.Height;
    assert(((uintptr_t)out->Data.Y%4096)==0 && out->Data.UV==out->Data.Y+plane);
    memset(out->Data.Y,81,plane);
    for(int i=0;i<plane/2;i+=2){out->Data.UV[i]=90;out->Data.UV[i+1]=240;}
    *task=(mfxSyncPoint)&handle;
    return MFX_ERR_NONE;
}
mfxStatus MFXVideoVPP_Close(mfxSession s){assert(s && vpp);vpp=0;return MFX_ERR_NONE;}
mfxStatus MFXVideoDECODE_Close(mfxSession s){assert(s && decode && !vpp);decode=0;return MFX_ERR_NONE;}
