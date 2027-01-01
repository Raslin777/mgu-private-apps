// Send a synthetic single-frame fixture through both supported H.264 paths.
#define VV_TEST
#define main inherited_fd_entry
#include "../native/receiver.cpp"
#undef main
#undef NDEBUG
#include <assert.h>
#include <vector>
using Bytes=std::vector<U>;
static int prefix(const Bytes &v,int i) {
    if(i+3>int(v.size()) || v[i] || v[i+1]) return 0;
    if(v[i+2]==1) return 3;
    return (i+4<=int(v.size()) && !v[i+2] && v[i+3]==1) ? 4:0;
}
static Bytes metadata(U app,U mode,U version=1) {
    Bytes msg={0,0,0,1,6,5,20};
    msg.insert(msg.end(),view_mode::cameraId,view_mode::cameraId+16);
    msg.insert(msg.end(),{version,app,mode,10,128});
    return msg;
}
static void modes(const Bytes &input) {
    using namespace view_mode;
    auto inspectBytes=[](const Bytes &b){return inspect(b.data(),int(b.size()));};
    assert(inspectBytes(input)==Mode::Untagged);
    auto good=metadata(1,2);
    assert(inspectBytes(good)==Mode::Free3D);
    auto truncated=good;
    truncated[6]=19;truncated.erase(truncated.end()-2);
    assert(inspectBytes(truncated)==Mode::Reject);
    assert(inspectBytes(metadata(1,2,2))==Mode::Reject);
    assert(inspectBytes(metadata(51,50))==Mode::Reject);
    assert(inspectBytes(metadata(1,0))==Mode::Reject);
    auto bad=metadata(2,5);
    assert(inspectBytes(bad)==Mode::Reject);
    auto both=good;
    both.insert(both.end(),bad.begin(),bad.end());
    assert(inspectBytes(both)==Mode::Reject);
    bad.pop_back();bad.pop_back();
    assert(inspectBytes(bad)==Mode::Reject);
    // An unrelated message containing an escaped start code comes first.
    good.insert(good.begin()+5,{4,3,0,0,3,1});
    assert(inspectBytes(good)==Mode::Free3D);
    auto tagged=metadata(1,2);
    tagged.insert(tagged.end(),input.begin(),input.end());
    static Decoder d;
    assert(d.start());
    d.packet(tagged.data(),int(tagged.size()));
    assert(d.tagged && !d.refused && d.seq==1);
    d.packet(input.data(),int(input.size()));
    assert(d.refused);
    printf("PASS 3D mode, missing tag, recorder, side, automatic, mixed and malformed SEI checks\n");
}
static void longSession() {
    IdleWatch idle(0);
    assert(idle.expired(6501));
    // Exercise a full hour of simulated requests and frames.
    for (int64_t t=0;t<3600000;t+=200) {
        assert(!idle.expired(t));
        idle.requested(t);
        assert(!idle.expired(t+150) && idle.expired(t+2401));
        idle.delivered(t+150);
        assert(!idle.expired(t+200) && idle.expired(t+1951));
    }
    printf("PASS one simulated hour of receiver activity, client and frame stalls expire\n");
}
static Bytes sample(const char *name) {
    FILE *file=fopen(name,"rb");assert(file);
    int n=int(fread(packet,1,limit,file));fclose(file);
    assert(n>0 && n<limit);
    return Bytes(packet,packet+n);
}
static void independent() {
    const auto intra=sample("intra.h264"),pred=sample("dependent.h264");
    static Decoder d;
    assert(d.start());
    d.packet(pred.data(),int(pred.size()));
    assert(!d.seq && !d.w);
    auto tagged=metadata(1,2);
    tagged.insert(tagged.end(),intra.begin(),intra.end());
    d.packet(tagged.data(),int(tagged.size()));
    assert(d.tagged && !d.refused && d.seq==1 && d.w==960 && d.h==360);
    d.discard();d.finish();
    // Lost packets leave a complete picture on show, and nothing decodes
    // until the next picture that needs no other one.
    assert(d.w==960 && d.resetCodec && d.shownAlone);
    auto later=metadata(1,2);
    later.insert(later.end(),pred.begin(),pred.end());
    d.packet(later.data(),int(later.size()));
    assert(d.seq==1 && d.resetCodec && !d.refused);
    d.packet(tagged.data(),int(tagged.size()));
    assert(d.seq==2 && d.w==960 && !d.resetCodec);
    // Each picture repeats the parameter sets. Exercise repeated queue
    // drains without starting a new decoder or waiting on the wall clock.
    d.discard();d.finish();
    for(int i=0;i<30;i++) {
        char name[32];snprintf(name,sizeof(name),"picture-%d.h264",i);
        auto picture=sample(name);
        auto frame=metadata(1,2);
        frame.insert(frame.end(),picture.begin(),picture.end());
        d.stamp=0;
        d.packet(frame.data(),int(frame.size()));
        assert(d.seq==3+i && !d.resetCodec && !d.refused);
    }
    puts("PASS 30 consecutive tagged I pictures, including frame number rollover");
    auto side=metadata(51,50);
    side.insert(side.end(),intra.begin(),intra.end());
    d.packet(side.data(),int(side.size()));
    assert(d.refused && d.seq==32);
    puts("PASS reject dependent startup, recover on tagged non-IDR I frame, reject side view");
}
static void newest() {
    using view_mode::content;
    const auto intra=sample("intra.h264"),pred=sample("dependent.h264");
    assert(content(intra.data(),int(intra.size())).alone());
    const auto p=content(pred.data(),int(pred.size()));
    assert(p.slices && p.sps && p.pps && !p.intra && !p.alone());
    const U half[]={0,0,0,1,1};
    assert(!content(half,sizeof(half)).intra);
    static Decoder d;
    assert(d.start() && !d.hardware);
    std::vector<Bytes> list;
    for(int i=0;i<8;i++) {char name[32];snprintf(name,sizeof(name),"picture-%d.h264",i);list.push_back(sample(name));}
    // Three pictures are queued: decode the last one only.
    for(int i=0;i<3;i++) d.take(list[i].data(),int(list[i].size()));
    assert(!d.seq);
    d.settle();
    assert(d.seq==1 && d.w && !d.resetCodec);
    // No client waits: keep the newest picture and decode it on request.
    d.want=false;
    for(int i=3;i<6;i++) {d.take(list[i].data(),int(list[i].size()));d.settle();}
    assert(d.seq==1 && d.heldSize==int(list[5].size()));
    d.want=true;d.settle();
    assert(d.seq==2 && !d.heldSize);
    d.settle();assert(d.seq==2);
    // Slow decoding keeps a picture, a long wait for a request does not.
    d.want=false;
    d.take(list[6].data(),int(list[6].size()));d.settle();
    d.heldAt-=Decoder::fresh;d.want=true;d.settle();
    assert(d.seq==2 && !d.heldSize && d.resetCodec);
    d.take(list[6].data(),int(list[6].size()));d.settle();
    assert(d.seq==3 && ms()-d.stamp<Decoder::fresh);
    d.seq=2;
    d.intel.step=IntelDecoder::Damaged;d.intel.status=-17;
    assert(d.tag()==((9u<<8|17u)<<20|2u));
    d.hardware=true;assert(d.tag()==2);
    d.seq=0xfffff;assert(d.tag()==0xfffff);d.seq++;assert(d.tag()==1);
    d.seq=2;d.hardware=false;
    // A wrong view among the queued pictures ends the session unseen.
    d.take(list[6].data(),int(list[6].size()));
    auto side=metadata(51,50);
    side.insert(side.end(),list[7].begin(),list[7].end());
    d.take(side.data(),int(side.size()));d.settle();
    assert(d.refused && d.seq==2 && !d.heldSize);
    puts("PASS newest queued picture only, picture kept for the next request, wrong view blocks the queue");
}
// Every output byte must equal the plain formula.
static void colors() {
    static Decoder d;
    static U y[1280*480],uv[1280*240];
    unsigned r=1;
    for(U &b:y) {r=r*1103515245u+12345u;b=U(r>>16);}
    for(U &b:uv) {r=r*1103515245u+12345u;b=U(r>>16);}
    d.want=true;
    d.render(1280,480,y,uv,uv+1,1280,1280,2,true,ms());
    assert(d.w==960 && d.h==360 && d.seq==1);
    for(int j=0;j<d.h;j++) for(int i=0;i<d.w;i++) {
        const int sx=i*1280/d.w,sy=j*480/d.h,at=sy/2*1280+sx/2*2;
        const int l=298*(int(y[sy*1280+sx])-16)+128,u=int(uv[at])-128,v=int(uv[at+1])-128;
        const U *p=d.pixels+4*(j*d.w+i);
        assert(p[0]==sat((l+409*v)>>8) && p[1]==sat((l-100*u-208*v)>>8) && p[2]==sat((l+516*u)>>8) && p[3]==255);
    }
    puts("PASS colors equal the reference formula at every pixel");
}
int main() {
    newest();
    colors();
    longSession();
    independent();
    FILE *f=fopen("sample.h264","rb");assert(f);
    int n=int(fread(packet,1,limit,f));fclose(f);
    static Decoder raw,rtp,gap;
    assert(raw.start() && rtp.start() && gap.start());
    raw.packet(packet,n);
    assert(raw.seq==1 && raw.w==682 && raw.h==512);
    Bytes input(packet,packet+n);
    modes(input);
    std::vector<Bytes> units;
    for(int at=0;at<n;) {
        int head=prefix(input,at);assert(head);at+=head;
        int end=at+1;
        while(end<n && !prefix(input,end)) end++;
        units.emplace_back(input.begin()+at,input.begin()+end);at=end;
    }
    assert(units.size()>=3 && (units[0][0]&31)==7 && (units[1][0]&31)==8);
    std::vector<Bytes> packets;
    Bytes stap={120};
    for(size_t i=0;i<2;i++) {
        const auto &u=units[i];
        stap.push_back(U(u.size()>>8));stap.push_back(U(u.size()));
        stap.insert(stap.end(),u.begin(),u.end());
    }
    packets.push_back(stap);
    for(size_t i=2;i<units.size();i++) {
        const auto &u=units[i];
        if(u.size()<1200) {packets.push_back(u); continue;}
        for(size_t a=1;a<u.size();a+=1100) {
            size_t z=std::min(a+1100,u.size());
            Bytes part={U((u[0]&224)|28),U((u[0]&31)|(a==1?128:0)|(z==u.size()?64:0))};
            part.insert(part.end(),u.begin()+a,u.begin()+z);packets.push_back(part);
        }
    }
    assert(packets.size()>10);
    static Decoder unmarked,mismatch;
    assert(unmarked.start() && mismatch.start());
    for(size_t i=0;i<packets.size();i++) {
        uint16_t seq=uint16_t(65534+i);
        Bytes wire={128,U(96|(i+1==packets.size()?128:0)),U(seq>>8),U(seq),0,0,0,1,0,0,0,1};
        wire.insert(wire.end(),packets[i].begin(),packets[i].end());
        rtp.packet(wire.data(),int(wire.size()));
        if(i!=4) gap.packet(wire.data(),int(wire.size()));
        auto malformed=wire;
        if(i==4) {assert((malformed[12]&31)==28);malformed[13]^=1;}
        mismatch.packet(malformed.data(),int(malformed.size()));
        // A marker on SPS/PPS is not a picture boundary. Repeat a fragment.
        wire[1]=i==0?224:96;
        unmarked.packet(wire.data(),int(wire.size()));
        if(i==4) unmarked.packet(wire.data(),int(wire.size()));
    }
    assert(!unmarked.seq && !mismatch.seq && mismatch.resetCodec);
    for(size_t i=0;i<packets.size();i++) {
        uint16_t seq=uint16_t(65534+packets.size()+i);
        Bytes wire={128,U(96|(i+1==packets.size()?128:0)),U(seq>>8),U(seq),0,0,0,2,0,0,0,1};
        wire.insert(wire.end(),packets[i].begin(),packets[i].end());
        mismatch.packet(wire.data(),int(wire.size()));
        if(i==0) unmarked.packet(wire.data(),int(wire.size()));
    }
    assert(mismatch.seq==1 && unmarked.seq==1);
    assert(!memcmp(unmarked.pixels,raw.pixels,raw.w*raw.h*4));
    puts("PASS timestamp boundary, duplicate, header marker and recovery after FU mismatch");
    assert(!gap.seq && rtp.seq==1 && rtp.w==raw.w && rtp.h==raw.h);
    assert(!memcmp(rtp.pixels,raw.pixels,raw.w*raw.h*4));
    printf("PASS %zu RTP packets match Annex B, missing fragment rejected\n",packets.size());
    return 0;
}
