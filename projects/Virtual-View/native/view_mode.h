// ICAM2 H.264 supplemental enhancement information (SEI).
// Include after the receiver's byte and size definitions.
#pragma once
namespace view_mode {
enum class Mode { Untagged, Free3D, Reject };
static constexpr U cameraId[] = {
    0xb6,0x2c,0x66,0x63,0x35,0x62,0x42,0x6c,
    0xfb,0x62,0x5e,0xf1,0x45,0xd3,0x41,0x53
};

// Read RBSP bytes without copying the payload or retaining location data.
struct Bits {
    const U *p, *end;
    int zeros=0;
    int next() {
        if (p==end) return -1;
        if (zeros>=2 && *p==3) {
            if (++p==end || *p>3) return -1;
            zeros=0;
        }
        int v=*p++;
        zeros=v==0 ? zeros+1 : 0;
        return v;
    }
    int number() {
        int n=0;
        for (;;) {
            int v=next();
            if (v<0 || n>limit-v) return -1;
            n+=v;
            if (v!=255) return n;
        }
    }
};

static Mode sei(const U *p,const U *end) {
    Bits b{p,end};
    Mode result=Mode::Untagged;
    while (b.p<end && !(end-b.p==1 && *b.p==128)) {
        int type=b.number(), n=b.number();
        if (type<0 || n<0 || n>end-b.p) return Mode::Reject;
        U head[19]={};
        for (int i=0;i<n;++i) {
            int v=b.next();
            if (v<0) return Mode::Reject;
            if (i<19) head[i]=U(v);
        }
        if (type==5 && n>=16 && !memcmp(head,cameraId,16)) {
            // v1, TOPREARVIEW, FREE_CAMERA. The next byte is a recorder
            // mosaic selector. Only currentState supplies the free-view angle.
            if (n<20 || head[16]!=1 || head[17]!=1 || head[18]!=2) return Mode::Reject;
            result=Mode::Free3D;
        }
    }
    return result;
}
static int start(const U *p,int n,int i) {
    for (;i+2<n;i++) if (!p[i] && !p[i+1] && p[i+2]==1) return i;
    return n;
}
static Mode inspect(const U *p,int n) {
    Mode result=Mode::Untagged;
    for (int i=start(p,n,0);i<n;) {
        int first=i+3;
        if (first>=n) return Mode::Reject;
        i=start(p,n,first+1);
        if ((p[first]&31)!=6) continue;
        int end=i;
        while (end>first+1 && !p[end-1]) --end;
        Mode m=sei(p+first+1,p+end);
        if (m==Mode::Reject) return m;
        if (m==Mode::Free3D) result=m;
    }
    return result;
}
// What one access unit needs from the pictures before it.
struct Content { bool slices=false, intra=true, sps=false, pps=false;
    bool alone() const {return slices && intra && sps && pps;}
};
static Content content(const U *p,int n) {
    Content c;
    for (int i=start(p,n,0);i<n;) {
        const int first=i+3;
        if (first>=n) break;
        i=start(p,n,first+1);
        const int type=p[first]&31;
        if (type==7) c.sps=true;
        if (type==8) c.pps=true;
        if (type<1 || type>5) continue;
        c.slices=true;
        // first_mb_in_slice and slice_type, both unsigned Exp-Golomb.
        int bit=(first+1)*8;
        const int end=i*8;
        int value[2]={-1,-1};
        for (int &v:value) {
            int zeros=0;
            while (bit<end && !(p[bit/8]>>(7-bit%8)&1)) {++bit;++zeros;}
            if (zeros>16 || bit+zeros>=end) {bit=end;break;}
            v=0;
            for (int k=0;k<=zeros;k++,bit++) v=v*2+(p[bit/8]>>(7-bit%8)&1);
            --v;
        }
        if (value[1]<0 || value[1]%5!=2) c.intra=false;
    }
    return c;
}
} // namespace view_mode
