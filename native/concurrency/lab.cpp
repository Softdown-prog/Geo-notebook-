// Geo Notebook: one original source, compiled in C++17 and C++20.
#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <ctime>
#include <iostream>
#include <mutex>
#include <memory>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>
#if __cplusplus >= 202002L
#include <barrier>
#include <latch>
#include <semaphore>
#endif
using U=std::uint64_t;
using Clock=std::chrono::steady_clock;
U mix(U x){x+=0x9e3779b97f4a7c15ULL;for(int i=0;i<8;++i){x^=x>>29;x*=0xbf58476d1ce4e5b9ULL;x^=x>>31;}return x;}
U chunk(U round,U items,unsigned worker,unsigned workers){
    U sum=0;for(U i=items*worker/workers;i<items*(worker+1)/workers;++i)sum+=mix(round*items+i);
    return sum;
}
template<class T> void join(std::vector<T>& ts){for(auto& t:ts)if(t.joinable())t.join();}
template<class Thread,class Work> void burst(unsigned workers,Work work){
    std::vector<Thread> ts;ts.reserve(workers);
    try{for(unsigned i=0;i<workers;++i)ts.emplace_back([&,i]{work(i);});}catch(...){join(ts);throw;}
    join(ts);
}
// A gate avoids stranding already-created workers in a barrier if thread creation fails.
template<class Work> std::vector<std::thread> persistent(unsigned workers,Work work){
    struct Gate{std::mutex m;std::condition_variable cv;bool ready=false,cancel=false;};
    auto gate=std::make_shared<Gate>();
    std::vector<std::thread> ts;ts.reserve(workers);
    auto release=[&](bool cancel){{std::lock_guard<std::mutex> lock(gate->m);gate->cancel=cancel;gate->ready=true;}gate->cv.notify_all();};
    try{
        for(unsigned i=0;i<workers;++i)ts.emplace_back([gate,work,i]()mutable{
            {std::unique_lock<std::mutex> lock(gate->m);gate->cv.wait(lock,[&]{return gate->ready;});if(gate->cancel)return;}
            work(i);
        });
    }catch(...){release(true);join(ts);throw;}
    release(false);return ts;
}
class CvBarrier{
    std::mutex m;std::condition_variable cv;unsigned total,arrived=0;U generation=0;
public:
    explicit CvBarrier(unsigned n):total(n){}
    void arrive_and_wait(){
        std::unique_lock<std::mutex> lock(m);auto gen=generation;
        if(++arrived==total){arrived=0;++generation;lock.unlock();cv.notify_all();}
        else cv.wait(lock,[&]{return generation!=gen;});
    }
};
class CvLatch{
    std::mutex m;std::condition_variable cv;unsigned remaining;
public:
    explicit CvLatch(unsigned n):remaining(n){}
    void count_down(){std::lock_guard<std::mutex> lock(m);if(--remaining==0)cv.notify_one();}
    void wait(){std::unique_lock<std::mutex> lock(m);cv.wait(lock,[&]{return remaining==0;});}
};
template<class Thread> U spawn(unsigned workers,U rounds,U items){
    U checksum=0;std::vector<U> partial(workers);
    for(U r=0;r<rounds;++r){
        burst<Thread>(workers,[&](unsigned i){partial[i]=chunk(r,items,i,workers);});
        for(auto x:partial)checksum+=x;
    }
    return checksum;
}
template<class Latch> U fanin(unsigned workers,U rounds,U items){
    U checksum=0;std::vector<U> partial(workers);
    for(U r=0;r<rounds;++r){
        Latch done(workers);std::vector<std::thread> ts;ts.reserve(workers);
        try{for(unsigned i=0;i<workers;++i)ts.emplace_back([&,i]{partial[i]=chunk(r,items,i,workers);done.count_down();});}
        catch(...){join(ts);throw;}
        done.wait();
        for(auto x:partial)checksum+=x;
        join(ts);
    }
    return checksum;
}
template<class Barrier> U frames(unsigned workers,U rounds,U items){
    Barrier barrier(workers+1);std::vector<U> partial(workers);U checksum=0;
    auto ts=persistent(workers,[&](unsigned i){
        for(U r=0;r<rounds;++r){barrier.arrive_and_wait();partial[i]=chunk(r,items,i,workers);barrier.arrive_and_wait();}
    });
    // Main thread consumes only after all workers finish each frame, then starts the next.
    for(U r=0;r<rounds;++r){barrier.arrive_and_wait();barrier.arrive_and_wait();for(auto x:partial)checksum+=x;}
    join(ts);return checksum;
}
class CvQueue{
    std::mutex m;std::condition_variable nonempty,nonfull;std::vector<U> ring;unsigned head=0,tail=0,size=0;
public:
    explicit CvQueue(unsigned capacity):ring(capacity){}
    void push(U item){
        std::unique_lock<std::mutex> lock(m);nonfull.wait(lock,[&]{return size<ring.size();});
        ring[tail]=item;tail=(tail+1)%ring.size();++size;lock.unlock();nonempty.notify_one();
    }
    U pop(){
        std::unique_lock<std::mutex> lock(m);nonempty.wait(lock,[&]{return size>0;});
        U item=ring[head];head=(head+1)%ring.size();--size;lock.unlock();nonfull.notify_one();return item;
    }
};
#if __cplusplus >= 202002L
class SemaphoreQueue{
    std::mutex m;std::vector<U> ring;unsigned head=0,tail=0;
    std::counting_semaphore<1024> slots,items{0};
public:
    explicit SemaphoreQueue(unsigned capacity):ring(capacity),slots(capacity){}
    void push(U item){slots.acquire();{std::lock_guard<std::mutex> lock(m);ring[tail]=item;tail=(tail+1)%ring.size();}items.release();}
    U pop(){items.acquire();U item;{std::lock_guard<std::mutex> lock(m);item=ring[head];head=(head+1)%ring.size();}slots.release();return item;}
};
#endif
template<class Queue> U queue(unsigned workers,U rounds,U items,unsigned capacity){
    U count=rounds*items;Queue q(capacity);std::vector<U> results(count);U checksum=0;
    auto ts=persistent(workers,[&](unsigned){for(;;){U i=q.pop();if(i==count)break;results[i]=mix(i);}});
    for(U i=0;i<count;++i)q.push(i);
    for(unsigned i=0;i<workers;++i)q.push(count);
    join(ts);for(U x:results)checksum+=x;
    return checksum;
}
class CvSignal{
    std::mutex m;std::condition_variable cv;U value=0;
public:
    void set(U v){{std::lock_guard<std::mutex> lock(m);value=v;}cv.notify_one();}
    void wait(U v){std::unique_lock<std::mutex> lock(m);cv.wait(lock,[&]{return value==v;});}
};
#if __cplusplus >= 202002L
class AtomicSignal{
    std::atomic<U> value{0};
public:
    void set(U v){value.store(v,std::memory_order_release);value.notify_one();}
    void wait(U v){auto seen=value.load(std::memory_order_acquire);while(seen!=v){value.wait(seen,std::memory_order_acquire);seen=value.load(std::memory_order_acquire);}}
};
#endif
template<class Signal> U handoff(U rounds){
    Signal signal;U data=0,checksum=0;
    std::thread worker([&]{for(U r=0;r<rounds;++r){signal.wait(2*r+1);data=mix(r);signal.set(2*r+2);}});
    for(U r=0;r<rounds;++r){signal.set(2*r+1);signal.wait(2*r+2);checksum+=data;}
    worker.join();return checksum;
}
U number(const char* arg,U max){std::string s(arg);if(s.empty()||s.find_first_not_of("0123456789")!=std::string::npos)throw std::invalid_argument("positive integer");
    U n=std::stoull(s);if(!n||n>max)throw std::invalid_argument("out of range");return n;}
int main(int argc,char** argv){
    try{
        if(argc!=7)throw std::invalid_argument("usage: lab scenario mechanism workers rounds items capacity");
        std::string scenario=argv[1],mechanism=argv[2];unsigned workers=number(argv[3],64);U rounds=number(argv[4],100000),items=number(argv[5],1000000);
        unsigned capacity=number(argv[6],1024);
        if(rounds*items>10000000ULL)throw std::invalid_argument("workload too large");
        if(scenario=="handoff"&&(workers!=1||items!=1))throw std::invalid_argument("handoff requires one worker and item");
        U checksum=0;auto start=Clock::now();auto cpuStart=std::clock();
        if(scenario=="spawn"&&mechanism=="thread")checksum=spawn<std::thread>(workers,rounds,items);
        else if(scenario=="fanin"&&mechanism=="cv_latch")checksum=fanin<CvLatch>(workers,rounds,items);
        else if(scenario=="frame"&&mechanism=="cv_barrier")checksum=frames<CvBarrier>(workers,rounds,items);
        else if(scenario=="queue"&&mechanism=="cv_queue")checksum=queue<CvQueue>(workers,rounds,items,capacity);
        else if(scenario=="handoff"&&mechanism=="cv_signal")checksum=handoff<CvSignal>(rounds);
#if __cplusplus >= 202002L
        else if(scenario=="spawn"&&mechanism=="jthread")checksum=spawn<std::jthread>(workers,rounds,items);
        else if(scenario=="fanin"&&mechanism=="latch")checksum=fanin<std::latch>(workers,rounds,items);
        else if(scenario=="frame"&&mechanism=="barrier")checksum=frames<std::barrier<>>(workers,rounds,items);
        else if(scenario=="queue"&&mechanism=="semaphore")checksum=queue<SemaphoreQueue>(workers,rounds,items,capacity);
        else if(scenario=="handoff"&&mechanism=="atomic_wait")checksum=handoff<AtomicSignal>(rounds);
#endif
        else throw std::invalid_argument("unsupported scenario/mechanism for this standard");
        auto cpuEnd=std::clock();auto elapsed=std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now()-start).count();
        // Independently compute serial oracle outside measured interval.
        U expected=0;for(U i=0;i<rounds*items;++i)expected+=mix(i);
        if(checksum!=expected||elapsed<=0)throw std::runtime_error("checksum_or_duration_mismatch");
        std::cout<<"{\"standard\":"<<(__cplusplus>=202002L?20:17)<<",\"scenario\":\""<<scenario<<"\",\"mechanism\":\""<<mechanism
            <<"\",\"workers\":"<<workers<<",\"rounds\":"<<rounds<<",\"itemsPerRound\":"<<items<<",\"capacity\":"<<capacity
            <<",\"wallNs\":\""<<elapsed<<"\",\"cpuClockTicks\":";
        if(cpuStart==static_cast<std::clock_t>(-1)||cpuEnd==static_cast<std::clock_t>(-1)||cpuEnd<cpuStart)std::cout<<"null";
        else std::cout<<"\""<<cpuEnd-cpuStart<<"\"";
        std::cout<<",\"cpuClockTicksPerSecond\":\""<<CLOCKS_PER_SEC<<"\",\"checksum\":\""<<checksum<<"\"}\n";
        return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
}
