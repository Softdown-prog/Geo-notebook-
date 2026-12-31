// Original Geo Notebook CPU compute backend. Binary v1 protocol, independent lanes.
// x86 SSE2 (baseline x86-64), otherwise portable scalar. No GPU libraries.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <stdexcept>
#include <vector>
#include <limits>
#include <cfenv>
#if defined(__SSE2__)
#include <emmintrin.h>
#endif
#if defined(__SSE2__) && !defined(GEO_VGPU_FORCE_SCALAR)
#define GEO_SSE2 1
#else
#define GEO_SSE2 0
#endif
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
namespace {
constexpr uint32_t Magic=0x3156474e, MaxBytes=256u*1024u*1024u;
enum Op:uint32_t { Load=1, Store, Constant, Index, Add, Sub, Mul };
struct Ins{uint32_t op,d,a,b;};
uint32_t word(){unsigned char b[4];if(!std::cin.read(reinterpret_cast<char*>(b),4))throw std::runtime_error("native_vgpu_truncated");return uint32_t(b[0])|(uint32_t(b[1])<<8)|(uint32_t(b[2])<<16)|(uint32_t(b[3])<<24);}
void wordOut(uint32_t v){unsigned char b[]={static_cast<unsigned char>(v),static_cast<unsigned char>(v>>8),static_cast<unsigned char>(v>>16),static_cast<unsigned char>(v>>24)};std::cout.write(reinterpret_cast<char*>(b),4);}
float fromBits(uint32_t u){float f;std::memcpy(&f,&u,4);return f;}
void require(bool ok,const char* tag){if(!ok)throw std::runtime_error(tag);}
using Buffers=std::vector<std::vector<float>>;
void scalar(const std::vector<Ins>& code,const Buffers& input,Buffers& out,uint32_t start,uint32_t end){
  std::array<float,64> r{};
  for(uint32_t i=start;i<end;i++)for(const auto& s:code){
    float v=0;
    switch(s.op){
      case Load:r[s.d]=input[s.a][i];continue;
      case Store:out[s.d][i]=r[s.a];continue;
      case Constant:v=fromBits(s.a);break;
      case Index:v=static_cast<float>(i);break;
      case Add:v=r[s.a]+r[s.b];break;
      case Sub:v=r[s.a]-r[s.b];break;
      case Mul:v=r[s.a]*r[s.b];break;
    }
    require(std::isfinite(v),"native_vgpu_nonfinite_result");r[s.d]=v;
  }
}
#if GEO_SSE2
void simd(const std::vector<Ins>& code,const Buffers& input,Buffers& out,uint32_t start,uint32_t end){
  alignas(16) __m128 r[64];
  const __m128i inf=_mm_set1_epi32(0x7f800000);
  uint32_t i=start;
  for(;i+4<=end;i+=4)for(const auto& s:code){
    __m128 v=_mm_setzero_ps();
    switch(s.op){
      case Load:r[s.d]=_mm_loadu_ps(&input[s.a][i]);continue;
      case Store:_mm_storeu_ps(&out[s.d][i],r[s.a]);continue;
      case Constant:v=_mm_set1_ps(fromBits(s.a));break;
      case Index:v=_mm_setr_ps(float(i),float(i+1),float(i+2),float(i+3));break;
      case Add:v=_mm_add_ps(r[s.a],r[s.b]);break;
      case Sub:v=_mm_sub_ps(r[s.a],r[s.b]);break;
      case Mul:v=_mm_mul_ps(r[s.a],r[s.b]);break;
    }
    const __m128i exp=_mm_and_si128(_mm_castps_si128(v),inf);
    require(_mm_movemask_ps(_mm_castsi128_ps(_mm_cmpeq_epi32(exp,inf)))==0,"native_vgpu_nonfinite_result");
    r[s.d]=v;
  }
  scalar(code,input,out,i,end);
}
#endif
}
int main(){
  try{
#ifdef _WIN32
    _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
#endif
    static_assert(sizeof(float)==4&&std::numeric_limits<float>::is_iec559,"requires IEEE float32");
    uint32_t endian=1;require(*reinterpret_cast<unsigned char*>(&endian)==1,"native_vgpu_little_endian_required");
    std::ios::sync_with_stdio(false);std::cin.tie(nullptr);
    require(std::fesetround(FE_TONEAREST)==0,"native_vgpu_round_mode");
#if defined(__SSE2__)
    // Preserve gradual underflow and nearest-even, even if inherited control state differs.
    _mm_setcsr(_mm_getcsr() & ~((1u<<15)|(1u<<6)|(3u<<13)));
#endif
    require(word()==Magic,"native_vgpu_bad_magic");
    const uint32_t size=word(),group=word(),regs=word(),ni=word(),no=word(),nc=word(),budget=word();
    require(size>0&&size<=10000000&&group>0&&group<=1024&&regs>0&&regs<=64&&ni<=16&&no>0&&no<=16&&nc>0&&nc<=256&&budget>0&&budget<=MaxBytes,"native_vgpu_invalid_limits");
    require(uint64_t(size)*4*(ni+no)+uint64_t(regs)*4*(GEO_SSE2?4:1)<=budget,"native_vgpu_budget_exceeded");
    std::vector<Ins> code;std::array<bool,64> initialized{};std::array<bool,16> stored{};
    auto read=[&](uint32_t r){require(r<regs&&initialized[r],"native_vgpu_invalid_register_read");};
    for(uint32_t i=0;i<nc;i++){
      Ins s{word(),word(),word(),word()};require(s.op>=Load&&s.op<=Mul,"native_vgpu_unsupported_op");
      if(s.op==Store){require(s.d<no&&!stored[s.d],"native_vgpu_invalid_store");read(s.a);stored[s.d]=true;}
      else{
        require(s.d<regs,"native_vgpu_invalid_register");
        if(s.op==Load)require(s.a<ni,"native_vgpu_invalid_load");
        else if(s.op==Constant)require(std::isfinite(fromBits(s.a)),"native_vgpu_invalid_constant");
        else if(s.op>=Add){read(s.a);read(s.b);}
        initialized[s.d]=true;
      }
      code.push_back(s);
    }
    for(uint32_t i=0;i<no;i++)require(stored[i],"native_vgpu_missing_output");
    Buffers in(ni),out(no);
    for(auto& b:in){b.resize(size);require(bool(std::cin.read(reinterpret_cast<char*>(b.data()),std::streamsize(size)*4)),"native_vgpu_truncated_input");for(float f:b)require(std::isfinite(f),"native_vgpu_nonfinite_input");}
    require(std::cin.peek()==std::char_traits<char>::eof(),"native_vgpu_trailing_input");
    for(auto& b:out)b.resize(size);
    uint64_t vectorLanes=0;
    for(uint32_t base=0;base<size;base+=group){
      const uint32_t end=std::min(base+group,size);
#if GEO_SSE2
      simd(code,in,out,base,end);vectorLanes+=((end-base)/4)*4;
#else
      scalar(code,in,out,base,end);
#endif
    }
    wordOut(Magic);wordOut(size);wordOut(no);wordOut(GEO_SSE2?4:1);wordOut(uint32_t(vectorLanes));
    for(const auto& b:out)std::cout.write(reinterpret_cast<const char*>(b.data()),std::streamsize(size)*4);
    require(bool(std::cout),"native_vgpu_write_failed");
    return 0;
  }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
}
