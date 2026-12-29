// Geo Notebook GPU probe, optional system OpenCL 1.2 runtime (Linux).
// Minimal ABI declarations for the standard C entry points; no SDK required.
#include <chrono>
#include <cstdint>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>
#ifdef __linux__
#include <dlfcn.h>
using I=std::int32_t;using U=std::uint32_t;using L=std::uint64_t;using H=void*;using S=std::size_t;
using Clock=std::chrono::steady_clock;
struct CL {
    void* lib=dlopen("libOpenCL.so.1",RTLD_NOW|RTLD_LOCAL);
    I (*platforms)(U,H*,U*)=nullptr;
    I (*devices)(H,L,U,H*,U*)=nullptr;
    I (*info)(H,U,S,void*,S*)=nullptr;
    H (*context)(const std::intptr_t*,U,const H*,void(*)(const char*,const void*,S,void*),void*,I*)=nullptr;
    H (*queue)(H,H,L,I*)=nullptr;
    H (*program)(H,U,const char**,const S*,I*)=nullptr;
    I (*build)(H,U,const H*,const char*,void(*)(H,void*),void*)=nullptr;
    H (*kernel)(H,const char*,I*)=nullptr;
    H (*buffer)(H,L,S,void*,I*)=nullptr;
    I (*arg)(H,U,S,const void*)=nullptr;
    I (*write)(H,H,U,S,S,const void*,U,const H*,H*)=nullptr;
    I (*read)(H,H,U,S,S,void*,U,const H*,H*)=nullptr;
    I (*enqueue)(H,H,U,const S*,const S*,const S*,U,const H*,H*)=nullptr;
    I (*finish)(H)=nullptr;
    I (*profile)(H,U,S,void*,S*)=nullptr;
    I (*releaseContext)(H)=nullptr;I (*releaseQueue)(H)=nullptr;I (*releaseProgram)(H)=nullptr;
    I (*releaseKernel)(H)=nullptr;I (*releaseBuffer)(H)=nullptr;I (*releaseEvent)(H)=nullptr;
    CL(const CL&)=delete;CL& operator=(const CL&)=delete;
    CL()=default;
    ~CL(){if(lib)dlclose(lib);}
    template<class T> bool load(T& f,const char* name){f=reinterpret_cast<T>(dlsym(lib,name));return f!=nullptr;}
    bool initialize(){
        if(!lib)return false;
#define LOAD(member,name) if(!load(member,name))return false
        LOAD(platforms,"clGetPlatformIDs");LOAD(devices,"clGetDeviceIDs");LOAD(info,"clGetDeviceInfo");
        LOAD(context,"clCreateContext");LOAD(queue,"clCreateCommandQueue");LOAD(program,"clCreateProgramWithSource");
        LOAD(build,"clBuildProgram");LOAD(kernel,"clCreateKernel");LOAD(buffer,"clCreateBuffer");
        LOAD(arg,"clSetKernelArg");LOAD(write,"clEnqueueWriteBuffer");LOAD(read,"clEnqueueReadBuffer");
        LOAD(enqueue,"clEnqueueNDRangeKernel");LOAD(finish,"clFinish");LOAD(profile,"clGetEventProfilingInfo");
        LOAD(releaseContext,"clReleaseContext");LOAD(releaseQueue,"clReleaseCommandQueue");
        LOAD(releaseProgram,"clReleaseProgram");LOAD(releaseKernel,"clReleaseKernel");LOAD(releaseBuffer,"clReleaseMemObject");
        LOAD(releaseEvent,"clReleaseEvent");
#undef LOAD
        return true;
    }
};
struct Owned{ H handle; I(*release)(H); ~Owned(){if(handle)release(handle);} Owned(H h,I(*r)(H)):handle(h),release(r){} Owned(const Owned&)=delete;};
void check(I code,const char* call){if(code!=0)throw std::runtime_error(std::string(call)+":"+std::to_string(code));}
void valid(H h,I error,const char* call){check(error,call);if(!h)throw std::runtime_error(std::string(call)+":null");}
void unavailable(const char* reason){std::cout<<"{\"status\":\"unavailable\",\"reason\":\""<<reason<<"\"}\n";}
std::string quoted(std::string s){
    std::string out="\"";
    for(unsigned char c:s){if(c=='"'||c=='\\'){out+='\\';out+=static_cast<char>(c);}else if(c>=32&&c<127)out+=static_cast<char>(c);else out+='?';}
    return out+"\"";
}
std::string name(CL& cl,H device){
    S n=0;if(cl.info(device,0x102b,0,nullptr,&n)!=0||n==0||n>4096)return "unknown";
    std::vector<char> s(n);if(cl.info(device,0x102b,n,s.data(),nullptr)!=0)return "unknown";
    return std::string(s.data(),s.back()==0?n-1:n);
}
U property(CL& cl,H d,U key){U n=0;return cl.info(d,key,sizeof(n),&n,nullptr)==0?n:0;}
const char* source=R"CLC(
__kernel void copy_items(__global const uint* a,__global uint* b){size_t i=get_global_id(0);b[i]=a[i];}
__kernel void mix_items(__global const uint* a,__global uint* b){
    size_t i=get_global_id(0);uint x=a[i];for(int j=0;j<32;++j){x^=x>>13;x*=0x85ebca6bU;x^=x<<7;}b[i]=x;
}
)CLC";
U mix(U x){for(int j=0;j<32;++j){x^=x>>13;x*=0x85ebca6bU;x^=x<<7;}return x;}
std::uint64_t ns(Clock::time_point t){return std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now()-t).count();}
void trial(CL& cl,H ctx,H queue,H program,S n,const std::string& work,const char* phase){
    std::vector<U> a(n),b(n);for(S i=0;i<n;++i)a[i]=static_cast<U>(i)^0x9e3779b9U;
    I err=0;Owned src(cl.buffer(ctx,4,n*sizeof(U),nullptr,&err),cl.releaseBuffer);valid(src.handle,err,"buffer_in");
    Owned dst(cl.buffer(ctx,2,n*sizeof(U),nullptr,&err),cl.releaseBuffer);valid(dst.handle,err,"buffer_out");
    Owned kernel(cl.kernel(program,work=="copy"?"copy_items":"mix_items",&err),cl.releaseKernel);valid(kernel.handle,err,"kernel");
    check(cl.arg(kernel.handle,0,sizeof(H),&src.handle),"arg0");check(cl.arg(kernel.handle,1,sizeof(H),&dst.handle),"arg1");
    const auto writeStart=Clock::now();check(cl.write(queue,src.handle,1,0,n*sizeof(U),a.data(),0,nullptr,nullptr),"write");
    const auto writeNs=ns(writeStart);
    H event=nullptr;const auto start=Clock::now();
    check(cl.enqueue(queue,kernel.handle,1,nullptr,&n,nullptr,0,nullptr,&event),"enqueue");
    Owned e(event,cl.releaseEvent);if(!event)throw std::runtime_error("missing_event");
    check(cl.finish(queue),"finish");const auto dispatchNs=ns(start);
    L t0=0,t1=0;
    check(cl.profile(event,0x1282,sizeof(t0),&t0,nullptr),"event_start");
    check(cl.profile(event,0x1283,sizeof(t1),&t1,nullptr),"event_end");
    if(t1<=t0)throw std::runtime_error("invalid_event_duration");
    const auto readStart=Clock::now();check(cl.read(queue,dst.handle,1,0,n*sizeof(U),b.data(),0,nullptr,nullptr),"read");
    const auto readNs=ns(readStart);
    L checksum=0;for(S i=0;i<n;++i){U want=work=="copy"?a[i]:mix(a[i]);if(b[i]!=want)throw std::runtime_error("gpu_checksum_mismatch");checksum+=b[i];}
    std::cout<<"{\"backend\":\"gpu\",\"workload\":\""<<work<<"\",\"workers\":1,\"phase\":\""<<phase
        <<"\",\"units\":\""<<(work=="copy"?8*n:n)<<"\",\"wallNs\":\""<<t1-t0
        <<"\",\"cycles\":null,\"instructions\":null,\"referenceTicks\":null,\"dispatchWallNs\":\""<<dispatchNs
        <<"\",\"transferWriteWallNs\":\""<<writeNs<<"\",\"transferReadWallNs\":\""<<readNs
        <<"\",\"checksum\":\""<<checksum<<"\"}\n";
}
S arg(const char* s,S max){std::string x(s);if(x.empty()||x.find_first_not_of("0123456789")!=std::string::npos)throw std::invalid_argument("integer");
    auto n=std::stoull(x);if(!n||n>max)throw std::invalid_argument("range");return static_cast<S>(n);}
int main(int argc,char** argv){
    try{
        if(argc!=4)throw std::invalid_argument("usage: gpu-opencl items trials holdoutItems");
        auto n=arg(argv[1],16000000),trials=arg(argv[2],15),holdout=arg(argv[3],16000000);
        if(trials<3)throw std::invalid_argument("minimum three trials");
        CL cl;if(!cl.initialize()){unavailable("opencl_runtime_or_entrypoints_missing");return 0;}
        U count=0;I error=cl.platforms(0,nullptr,&count);
        if(error==-1001||(error==0&&count==0)){unavailable("no_opencl_platform");return 0;}
        check(error,"platforms");if(count>1024)throw std::runtime_error("platform_count");
        std::vector<H> platforms(count);check(cl.platforms(count,platforms.data(),nullptr),"platform_list");
        H device=nullptr;
        for(H p:platforms){U total=0;error=cl.devices(p,4,0,nullptr,&total);
            if(error==-1||(error==0&&total==0))continue;
            check(error,"devices");check(cl.devices(p,4,1,&device,nullptr),"gpu_device");break;}
        if(!device){unavailable("no_opencl_gpu");return 0;}
        std::cout<<"{\"status\":\"device\",\"name\":"<<quoted(name(cl,device))<<",\"computeUnits\":"<<property(cl,device,0x1002)
            <<",\"reportedMaxClockMHz\":"<<property(cl,device,0x100c)<<"}\n";
        Owned ctx(cl.context(nullptr,1,&device,nullptr,nullptr,&error),cl.releaseContext);valid(ctx.handle,error,"context");
        Owned queue(cl.queue(ctx.handle,device,2,&error),cl.releaseQueue);valid(queue.handle,error,"queue");
        Owned program(cl.program(ctx.handle,1,&source,nullptr,&error),cl.releaseProgram);valid(program.handle,error,"program");
        check(cl.build(program.handle,1,&device,nullptr,nullptr,nullptr),"build");
        for(const std::string work:{"copy","mix"}){
            for(S i=0;i<trials;++i)trial(cl,ctx.handle,queue.handle,program.handle,n,work,"train");
            for(S i=0;i<3;++i)trial(cl,ctx.handle,queue.handle,program.handle,holdout,work,"holdout");
        }
        return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
}
#else
int main(){std::cout<<"{\"status\":\"unavailable\",\"reason\":\"unsupported_platform\"}\n";}
#endif
