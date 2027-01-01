// Virtual View, MIT. The MGU's Media SDK and VA runtime are optional.
// Resolve every symbol before opening a session. No Intel dependency at exec.
#pragma once
#include "mfx/mfxvideo.h"
#include <fcntl.h>
#include <stddef.h>

struct IntelDecoder {
    enum Result { Waiting, Ready, Failed };
    // Where the last failure happened. The app shows it beside the decoder name.
    enum Step { None, Device, Libraries, Display, Session, Headers, Setup, Submit, Sync, Damaged, Scale, NoPicture };
    int step=None, status=0;
    Result failed(Step where,int code) {step=where;status=code;return Failed;}
    void *va=nullptr, *drm=nullptr, *sdk=nullptr, *display=nullptr;
    int fd=-1;
    void *(*getDisplay)(int)=nullptr;
    int (*initialize)(void*,int*,int*)=nullptr;
    int (*terminate)(void*)=nullptr;
    decltype(&MFXInit) init=nullptr;
    decltype(&MFXClose) closeSession=nullptr;
    decltype(&MFXVideoCORE_SetHandle) setHandle=nullptr;
    decltype(&MFXVideoCORE_SyncOperation) sync=nullptr;
    decltype(&MFXVideoDECODE_DecodeHeader) readHeader=nullptr;
    decltype(&MFXVideoDECODE_QueryIOSurf) requirements=nullptr;
    decltype(&MFXVideoDECODE_Init) beginDecode=nullptr;
    decltype(&MFXVideoDECODE_Close) endDecode=nullptr;
    decltype(&MFXVideoDECODE_DecodeFrameAsync) submit=nullptr;
    decltype(&MFXVideoVPP_QueryIOSurf) vppRequirements=nullptr;
    decltype(&MFXVideoVPP_Init) beginVpp=nullptr;
    decltype(&MFXVideoVPP_Close) endVpp=nullptr;
    decltype(&MFXVideoVPP_RunFrameVPPAsync) process=nullptr;

    mfxSession session=nullptr;
    bool decoding=false,processing=false;
    static constexpr int capacity=64;
    int count=0, misses=0;
    mfxU64 serial=0, opened=0;
    mfxFrameSurface1 surfaces[capacity]{}, output{};
    mfxFrameSurface1 *pool[capacity]{};
    mfxExtOpaqueSurfaceAlloc allocation{}, input{};
    mfxExtBuffer *extensions[2]{};
    alignas(4096) U nv12[maxW*maxH*3/2];
    static_assert(maxW%64==0 && maxH%16==0,"NV12 pitch and height");

    template<class F> static bool bind(void *lib,const char *name,F &fn) {
        fn=reinterpret_cast<F>(dlsym(lib,name));
        return fn!=nullptr;
    }
    // Errors are negative. Positive values are notices, such as a corrected
    // parameter or a repeated parameter set.
    static bool ok(mfxStatus status) {return status>=MFX_ERR_NONE;}
    // Without an IDR picture before it the SDK can report missing references
    // on an I picture, although an I picture uses none.
    static constexpr unsigned references=0x10|0x20;
    mfxStatus finish(mfxSyncPoint task) {
        mfxStatus result=MFX_WRN_IN_EXECUTION;
        for(int i=0;i<6 && result==MFX_WRN_IN_EXECUTION;i++) result=sync(session,task,100);
        return result;
    }
    bool openDevice() {
        fd=open("/dev/dri/renderD128",O_RDWR|O_CLOEXEC);
        if(fd<0) {failed(Device,errno);return false;}
        failed(Libraries,0);
        va=dlopen("libva.so.1",RTLD_NOW|RTLD_LOCAL);
        drm=dlopen("libva-drm.so.1",RTLD_NOW|RTLD_LOCAL);
        sdk=dlopen("libmfxhw64.so",RTLD_NOW|RTLD_LOCAL);
        if(!sdk) sdk=dlopen("libmfxhw64-p.so.1.24",RTLD_NOW|RTLD_LOCAL);
        if(!va || !drm || !sdk ||
           !bind(drm,"vaGetDisplayDRM",getDisplay) ||
           !bind(va,"vaInitialize",initialize) || !bind(va,"vaTerminate",terminate) ||
           !bind(sdk,"MFXInit",init) || !bind(sdk,"MFXClose",closeSession) ||
           !bind(sdk,"MFXVideoCORE_SetHandle",setHandle) ||
           !bind(sdk,"MFXVideoCORE_SyncOperation",sync) ||
           !bind(sdk,"MFXVideoDECODE_DecodeHeader",readHeader) ||
           !bind(sdk,"MFXVideoDECODE_QueryIOSurf",requirements) ||
           !bind(sdk,"MFXVideoDECODE_Init",beginDecode) ||
           !bind(sdk,"MFXVideoDECODE_Close",endDecode) ||
           !bind(sdk,"MFXVideoDECODE_DecodeFrameAsync",submit) ||
           !bind(sdk,"MFXVideoVPP_QueryIOSurf",vppRequirements) ||
           !bind(sdk,"MFXVideoVPP_Init",beginVpp) ||
           !bind(sdk,"MFXVideoVPP_Close",endVpp) ||
           !bind(sdk,"MFXVideoVPP_RunFrameVPPAsync",process)) return false;
        void *d=getDisplay(fd);
        int major=0,minor=0;
        if(!d || initialize(d,&major,&minor)!=0) {failed(Display,0);return false;}
        display=d;
        return newSession();
    }
    void reset() {
        if(processing) endVpp(session);
        if(decoding) endDecode(session);
        if(session) closeSession(session);
        session=nullptr;processing=decoding=false;
        count=misses=0;opened=serial;
    }
    bool newSession() {
        reset();
        mfxVersion api{};
        api.Major=MFX_VERSION_MAJOR;api.Minor=MFX_VERSION_MINOR;
        auto code=init(MFX_IMPL_HARDWARE|MFX_IMPL_VIA_VAAPI,&api,&session);
        if(ok(code) && session) code=setHandle(session,MFX_HANDLE_VA_DISPLAY,display);
        if(ok(code) && session) return true;
        failed(Session,code);
        return false;
    }
    void shutdown() {
        reset();
        if(display) terminate(display);
        if(fd>=0) close(fd);
        if(sdk) dlclose(sdk);
        if(drm) dlclose(drm);
        if(va) dlclose(va);
        fd=-1;display=va=drm=sdk=nullptr;
    }
    ~IntelDecoder(){shutdown();}

    bool configure(mfxVideoParam &params) {
        auto &src=params.mfx.FrameInfo;
        if(src.FourCC!=MFX_FOURCC_NV12 || src.ChromaFormat!=MFX_CHROMAFORMAT_YUV420 ||
           src.Width>4096 || src.Height>2176 || src.CropW<16 || src.CropH<16 ||
           src.CropX+src.CropW>src.Width || src.CropY+src.CropH>src.Height) return false;
        params.AsyncDepth=1;
        params.mfx.DecodedOrder=1;
        params.IOPattern=MFX_IOPATTERN_OUT_OPAQUE_MEMORY;

        // Keep reference pictures in the GPU pool. VPP transfers only the
        // visible, scaled image to our bounded, aligned NV12 output surface.
        mfxVideoParam v{};
        v.AsyncDepth=1;
        v.IOPattern=MFX_IOPATTERN_IN_OPAQUE_MEMORY|MFX_IOPATTERN_OUT_SYSTEM_MEMORY;
        v.vpp.In=src;
        if(!src.FrameRateExtN || !src.FrameRateExtD) {
            v.vpp.In.FrameRateExtN=30;v.vpp.In.FrameRateExtD=1;
        }
        auto &dest=v.vpp.Out;
        if(v.vpp.In.PicStruct==0) v.vpp.In.PicStruct=MFX_PICSTRUCT_PROGRESSIVE;
        dest=v.vpp.In;
        int w=src.CropW,h=src.CropH;
        if(w>maxW){h=h*maxW/w;w=maxW;}
        if(h>maxH){w=w*maxH/h;h=maxH;}
        if(w<2 || h<2) return false;
        dest.CropX=dest.CropY=0;
        dest.CropW=w&~1;dest.CropH=h&~1;
        dest.Width=(w+15)&~15;dest.Height=(h+15)&~15;
        dest.PicStruct=MFX_PICSTRUCT_PROGRESSIVE;

        mfxFrameAllocRequest req{},vr[2]{};
        status=requirements(session,&params,&req);
        if(!ok(mfxStatus(status))) return false;
        status=vppRequirements(session,&v,vr);
        if(!ok(mfxStatus(status))) return false;
        count=int(req.NumFrameSuggested)+vr[0].NumFrameSuggested;
        if(!req.NumFrameSuggested || count>capacity) return false;
        for(int i=0;i<count;i++) {
            surfaces[i]={};surfaces[i].Info=src;pool[i]=&surfaces[i];
        }
        allocation={}; input={};
        allocation.Header={MFX_EXTBUFF_OPAQUE_SURFACE_ALLOCATION,sizeof(allocation)};
        allocation.Out.Type=req.Type;
        allocation.Out.Surfaces=pool;
        allocation.Out.NumSurface=count;
        input.Header=allocation.Header;
        input.In=allocation.Out;
        extensions[0]=&allocation.Header; extensions[1]=&input.Header;
        params.ExtParam=&extensions[0];params.NumExtParam=1;
        v.ExtParam=&extensions[1];v.NumExtParam=1;
        status=beginDecode(session,&params);
        decoding=status>=0;
        if(!decoding) return false;
        status=beginVpp(session,&v);
        processing=status>=0;
        if(!processing || dest.Width>maxW || dest.Height>maxH ||
           dest.CropW>dest.Width || dest.CropH>dest.Height) return false;
        output={};output.Info=dest;
        output.Data.Pitch=maxW;
        output.Data.Y=nv12;
        output.Data.UV=nv12+maxW*dest.Height;
        return true;
    }

    Result waitForInput() {return ++misses>=4 ? failed(NoPicture,MFX_ERR_MORE_DATA) : Waiting;}
    // alone: every slice is intra coded and the parameter sets are included.
    Result decode(const U *bytes,int size,bool alone) {
        mfxBitstream bs{};
        bs.Data=const_cast<U*>(bytes);
        bs.MaxLength=bs.DataLength=size;
        bs.DataFlag=MFX_BITSTREAM_COMPLETE_FRAME;
        bs.TimeStamp=++serial;
        if(!decoding) {
            auto probe=bs; // DecodeHeader can advance the bitstream.
            mfxVideoParam params{};
            params.mfx.CodecId=MFX_CODEC_AVC;
            auto code=readHeader(session,&probe,&params);
            if(code==MFX_ERR_MORE_DATA) return waitForInput();
            if(!ok(code)) return failed(Headers,code);
            status=0;
            if(!configure(params)) return failed(Setup,status);
        }
        mfxFrameSurface1 *image=nullptr;
        mfxSyncPoint task=nullptr;
        // A repeated SPS, a busy device and a wanted surface all ask for the
        // same call again. Bound them together.
        mfxStatus code=MFX_ERR_NONE;
        for(int attempt=0;attempt<100 && !task;attempt++) {
            mfxFrameSurface1 *work=nullptr;
            for(int i=0;i<count;i++) if(!pool[i]->Data.Locked){work=pool[i];break;}
            if(!work) {code=MFX_ERR_MORE_SURFACE;usleep(1000);continue;}
            image=nullptr;
            code=submit(session,&bs,work,&image,&task);
            if(code==MFX_ERR_MORE_DATA) return waitForInput();
            if(code==MFX_WRN_DEVICE_BUSY) usleep(1000);
            else if(!ok(code) && code!=MFX_ERR_MORE_SURFACE) return failed(Submit,code);
        }
        if(!image || !task) return failed(Submit,code);
        code=finish(task);
        if(code!=MFX_ERR_NONE) return failed(Sync,code);
        // Each access unit was checked for the 3D mode before it came here.
        // So any picture of this session may be shown, and none of an older one.
        if(image->Data.TimeStamp<=opened || image->Data.TimeStamp>serial) return failed(NoPicture,0);
        if(image->Data.Corrupted & ~(alone?references:0u)) return failed(Damaged,image->Data.Corrupted);
        task=nullptr;
        for(int attempt=0;attempt<100 && !task;attempt++) {
            code=process(session,image,&output,nullptr,&task);
            if(code!=MFX_WRN_DEVICE_BUSY) break;
            task=nullptr;
            usleep(1000);
        }
        if(!ok(code) || !task) return failed(Scale,code);
        code=finish(task);
        if(code!=MFX_ERR_NONE) return failed(Scale,code);
        if((output.Data.Corrupted & ~(alone?references:0u)) ||
           output.Info.CropX || output.Info.CropY || !output.Info.CropW || !output.Info.CropH ||
           output.Info.Width>maxW || output.Info.Height>maxH ||
           output.Info.CropW>output.Info.Width || output.Info.CropH>output.Info.Height ||
           output.Data.Pitch!=maxW || output.Data.Y!=nv12 ||
           output.Data.UV!=nv12+maxW*output.Info.Height) return failed(Scale,0);
        misses=0;
        return Ready;
    }
};
