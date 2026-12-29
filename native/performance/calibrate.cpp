// Original Geo Notebook benchmark: three workloads, per-thread hardware PMU.
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <iostream>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>
#if defined(__linux__)
#include <cerrno>
#include <linux/perf_event.h>
#include <sys/ioctl.h>
#include <sys/syscall.h>
#include <unistd.h>
#endif
#if defined(__GNUC__) && (defined(__x86_64__) || defined(__i386__))
#include <cpuid.h>
#include <x86intrin.h>
#define GEO_X86_TSC
#endif
using u64=std::uint64_t;
using Clock=std::chrono::steady_clock;
struct PmuResult {u64 cycles=0,instructions=0; bool valid=false; int error=0;};
class Pmu {
#if defined(__linux__)
    int leader=-1, member=-1;
#endif
    int error=0;
public:
    Pmu(){
#if defined(__linux__)
        perf_event_attr a{};
        a.size=sizeof(a);a.type=PERF_TYPE_HARDWARE;a.config=PERF_COUNT_HW_CPU_CYCLES;
        a.disabled=1;a.exclude_kernel=1;a.exclude_hv=1;
        a.read_format=PERF_FORMAT_GROUP|PERF_FORMAT_TOTAL_TIME_ENABLED|PERF_FORMAT_TOTAL_TIME_RUNNING;
        leader=static_cast<int>(syscall(SYS_perf_event_open,&a,0,-1,-1,0));
        if(leader<0){error=errno;return;}
        a.config=PERF_COUNT_HW_INSTRUCTIONS;a.disabled=0;
        member=static_cast<int>(syscall(SYS_perf_event_open,&a,0,-1,leader,0));
        if(member<0)error=errno;
#endif
    }
    Pmu(const Pmu&)=delete;
    Pmu& operator=(const Pmu&)=delete;
    ~Pmu(){
#if defined(__linux__)
        if(member>=0)close(member);
        if(leader>=0)close(leader);
#endif
    }
    void start(){
#if defined(__linux__)
        if(!error&&leader>=0&&member>=0&&(ioctl(leader,PERF_EVENT_IOC_RESET,PERF_IOC_FLAG_GROUP)<0||
          ioctl(leader,PERF_EVENT_IOC_ENABLE,PERF_IOC_FLAG_GROUP)<0))error=errno;
#endif
    }
    PmuResult stop(){
#if defined(__linux__)
        if(error||leader<0||member<0)return {0,0,false,error};
        if(ioctl(leader,PERF_EVENT_IOC_DISABLE,PERF_IOC_FLAG_GROUP)<0)return {0,0,false,errno};
        u64 v[5]{};
        auto n=read(leader,v,sizeof(v));
        if(n<0)return {0,0,false,errno};
        // Reject partial/multiplexed events rather than calling scaled values physical observations.
        if(n!=sizeof(v)||v[0]!=2||v[1]==0||v[1]!=v[2]||v[3]==0||v[4]==0)return {0,0,false,0};
        return {v[3],v[4],true,0};
#else
        return {};
#endif
    }
};
struct Tick {u64 value=0;unsigned aux=0;bool valid=false;};
bool tscAvailable(){
#ifdef GEO_X86_TSC
    unsigned a,b,c,d;
    if(__get_cpuid_max(0x80000000,nullptr)<0x80000007)return false;
    __cpuid(0x80000001,a,b,c,d);if(!(d&(1u<<27)))return false;
    __cpuid(0x80000007,a,b,c,d);return (d&(1u<<8))!=0;
#else
    return false;
#endif
}
Tick tick(bool supported){
#ifdef GEO_X86_TSC
    if(supported){unsigned aux;_mm_lfence();auto v=__rdtscp(&aux);_mm_lfence();return {v,aux,true};}
#else
    (void)supported;
#endif
    return {};
}
u64 mix(u64 i){
    auto x=i+0x9e3779b97f4a7c15ULL;
    for(int j=0;j<12;++j){x^=x>>29;x*=0xbf58476d1ce4e5b9ULL;x^=x>>31;}
    return x;
}
u64 argument(const char* s,u64 max){
    std::string x(s);
    if(x.empty()||x.find_first_not_of("0123456789")!=std::string::npos)throw std::invalid_argument("positive integer expected");
    auto n=std::stoull(x);if(n==0||n>max)throw std::invalid_argument("argument outside limits");return n;
}
void run(const std::string& workload,u64 n,unsigned workers,const char* phase,bool tsc){
    std::vector<u64> input,output,partial(workers);
    std::vector<PmuResult> counters(workers);
    std::vector<std::thread> threads;threads.reserve(workers);
    if(workload=="copy"){input.resize(n);output.resize(n);for(u64 i=0;i<n;++i)input[i]=i^0xa5a5a5a5ULL;}
    std::mutex mutex;u64 shared=0;
    auto doWork=[&](unsigned id){
        Pmu pmu;pmu.start();
        const u64 first=n*id/workers,last=n*(id+1)/workers;
        if(workload=="compute"){u64 sum=0;for(u64 i=first;i<last;++i)sum+=mix(i);partial[id]=sum;}
        else if(workload=="copy"){for(u64 i=first;i<last;++i)output[i]=input[i];}
        else {for(u64 i=first;i<last;++i){std::lock_guard<std::mutex> guard(mutex);++shared;}}
        counters[id]=pmu.stop();
    };
    const auto start=Clock::now();const auto t0=tick(tsc);
    try{
        if(workers==1)doWork(0);
        else for(unsigned i=0;i<workers;++i)threads.emplace_back(doWork,i);
    }catch(...){for(auto& t:threads)t.join();throw;}
    for(auto& t:threads)t.join();
    const auto t1=tick(tsc);const auto elapsed=std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now()-start).count();
    u64 checksum=0;
    if(workload=="copy"){
        for(u64 i=0;i<n;++i){if(output[i]!=input[i])throw std::runtime_error("copy mismatch");checksum+=output[i];}
    }else if(workload=="mutex"){
        if(shared!=n)throw std::runtime_error("mutex mismatch");
        checksum=shared;
    }else for(auto x:partial)checksum+=x;
    bool pmuValid=true;int error=0;u64 cycles=0,instructions=0;
    for(auto c:counters){pmuValid=pmuValid&&c.valid;if(c.error)error=c.error;cycles+=c.cycles;instructions+=c.instructions;}
    std::cout<<"{\"backend\":\"cpu\",\"workload\":\""<<workload<<"\",\"workers\":"<<workers
        <<",\"phase\":\""<<phase<<"\",\"units\":\""<<(workload=="copy"?16*n:n)<<"\",\"wallNs\":\""<<elapsed
        <<"\",\"cycles\":";
    if(pmuValid)std::cout<<"\""<<cycles<<"\"";else std::cout<<"null";
    std::cout<<",\"instructions\":";
    if(pmuValid)std::cout<<"\""<<instructions<<"\"";else std::cout<<"null";
    std::cout<<",\"referenceTicks\":";
    if(t0.valid&&t1.valid&&t0.aux==t1.aux&&t1.value>t0.value)std::cout<<"\""<<t1.value-t0.value<<"\"";else std::cout<<"null";
    std::cout<<",\"pmuErrno\":"<<error<<",\"checksum\":\""<<checksum<<"\"}\n";
}
int main(int argc,char** argv){
    try{
        if(argc!=6)throw std::invalid_argument("usage: calibrate compute|copy|mutex items maxWorkers trials holdoutItems");
        std::string workload(argv[1]);if(workload!="compute"&&workload!="copy"&&workload!="mutex")throw std::invalid_argument("workload");
        const auto limit=workload=="copy"?16000000ULL:100000000ULL;
        auto n=argument(argv[2],limit),h=argument(argv[5],limit);
        auto maxWorkers=static_cast<unsigned>(argument(argv[3],64)),trials=static_cast<unsigned>(argument(argv[4],15));
        if(trials<3)throw std::invalid_argument("at least three training trials");
        std::vector<unsigned> counts;
        for(unsigned w=1;w<=maxWorkers;w*=2)counts.push_back(w);
        if(counts.back()!=maxWorkers)counts.push_back(maxWorkers);
        const bool tsc=tscAvailable();
        for(unsigned i=0;i<trials;++i){
            // Interleave worker counts, reverse every other trial to reduce order bias.
            if(i%2==1)std::reverse(counts.begin(),counts.end());
            for(auto w:counts)run(workload,n,w,"train",tsc);
            if(i%2==1)std::reverse(counts.begin(),counts.end());
        }
        for(unsigned i=0;i<3;++i){
            if(i%2==1)std::reverse(counts.begin(),counts.end());
            for(auto w:counts)run(workload,h,w,"holdout",tsc);
            if(i%2==1)std::reverse(counts.begin(),counts.end());
        }
    }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
}
