// Send the real single-frame test picture through both supported H.264 paths.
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
int main() {
    FILE *f=fopen("sample.h264","rb");assert(f);
    int n=int(fread(packet,1,limit,f));fclose(f);
    static Decoder raw,rtp,gap;
    assert(raw.start() && rtp.start() && gap.start());
    raw.packet(packet,n);
    assert(raw.seq==1 && raw.w==682 && raw.h==512);
    Bytes input(packet,packet+n);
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
    for(size_t i=0;i<packets.size();i++) {
        uint16_t seq=uint16_t(65534+i);
        Bytes wire={128,U(96|(i+1==packets.size()?128:0)),U(seq>>8),U(seq),0,0,0,1,0,0,0,1};
        wire.insert(wire.end(),packets[i].begin(),packets[i].end());
        rtp.packet(wire.data(),int(wire.size()));
        if(i!=4) gap.packet(wire.data(),int(wire.size()));
    }
    assert(!gap.seq && rtp.seq==1 && rtp.w==raw.w && rtp.h==raw.h);
    assert(!memcmp(rtp.pixels,raw.pixels,raw.w*raw.h*4));
    printf("PASS %zu RTP packets match Annex B, missing fragment rejected\n",packets.size());
    return 0;
}
