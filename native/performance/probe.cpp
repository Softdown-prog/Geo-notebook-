// Original Geo Notebook optional C++17 performance probe. No external dependencies.
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <ctime>
#include <iostream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>
#ifdef __linux__
#include <cerrno>
#include <linux/perf_event.h>
#include <sys/ioctl.h>
#include <sys/syscall.h>
#include <unistd.h>
#endif

class Counter {
#ifdef __linux__
    int fd_ = -1;
    int error_ = 0;
#endif
public:
    explicit Counter(bool cycles) {
#ifdef __linux__
        perf_event_attr attr{};
        attr.type = PERF_TYPE_HARDWARE;
        attr.size = sizeof(attr);
        attr.config = cycles ? PERF_COUNT_HW_CPU_CYCLES : PERF_COUNT_HW_INSTRUCTIONS;
        attr.disabled = 1;
        attr.inherit = 1; // threads created after the event is opened
        attr.exclude_kernel = 1;
        attr.exclude_hv = 1;
        attr.read_format = PERF_FORMAT_TOTAL_TIME_ENABLED | PERF_FORMAT_TOTAL_TIME_RUNNING;
        fd_ = static_cast<int>(syscall(SYS_perf_event_open, &attr, 0, -1, -1, 0));
        if (fd_ < 0) error_ = errno;
#else
        (void)cycles;
#endif
    }
    Counter(const Counter&) = delete;
    Counter& operator=(const Counter&) = delete;
    ~Counter() {
#ifdef __linux__
        if (fd_ >= 0) close(fd_);
#endif
    }
    void start() {
#ifdef __linux__
        if (fd_ >= 0 && (ioctl(fd_, PERF_EVENT_IOC_RESET, 0) < 0 ||
                        ioctl(fd_, PERF_EVENT_IOC_ENABLE, 0) < 0)) error_ = errno;
#endif
    }
    void stop() {
#ifdef __linux__
        if (fd_ >= 0 && ioctl(fd_, PERF_EVENT_IOC_DISABLE, 0) < 0) error_ = errno;
#endif
    }
    void print() {
#ifdef __linux__
        struct { std::uint64_t raw, enabled, running; } value{};
        if (fd_ >= 0 && !error_) {
            auto n = read(fd_, &value, sizeof(value));
            if (n == sizeof(value) && value.running > 0) {
                std::cout << "{\"raw\":\"" << value.raw << "\",\"enabledNs\":\"" << value.enabled
                          << "\",\"runningNs\":\"" << value.running << "\"}";
                return;
            }
            error_ = n < 0 ? errno : 0;
        }
        std::cout << "{\"raw\":null,\"errno\":" << error_ << "}";
#else
        std::cout << "{\"raw\":null,\"reason\":\"unsupported_platform\"}";
#endif
    }
};

std::uint64_t work(std::uint64_t begin, std::uint64_t end) {
    std::uint64_t sum = 0;
    for (auto i = begin; i < end; ++i) {
        // Unsigned wraparound is defined by C++; checksum is independent of partition.
        auto x = i + 0x9e3779b97f4a7c15ULL;
        for (int j = 0; j < 8; ++j) {
            x ^= x >> 29; x *= 0xbf58476d1ce4e5b9ULL; x ^= x >> 31;
        }
        sum += x;
    }
    return sum;
}
std::uint64_t trial(std::uint64_t n, unsigned workers) {
    Counter cycles(true), instructions(false);
    std::vector<std::uint64_t> parts(workers);
    std::vector<std::thread> threads;
    threads.reserve(workers);
    auto start = std::chrono::steady_clock::now();
    auto cpuStart = std::clock();
    cycles.start(); instructions.start();
    try {
        if (workers == 1) {
            parts[0] = work(0, n);
        } else {
            for (unsigned i = 0; i < workers; ++i)
                threads.emplace_back([&,i]{ parts[i] = work(n*i/workers,n*(i+1)/workers); });
        }
    } catch (...) {
        for (auto& thread : threads) thread.join();
        throw;
    }
    for (auto& thread : threads) thread.join();
    instructions.stop(); cycles.stop();
    auto cpuStop = std::clock();
    auto elapsed = std::chrono::duration_cast<std::chrono::nanoseconds>(
        std::chrono::steady_clock::now()-start).count();
    std::uint64_t checksum=0;
    for (auto part : parts) checksum += part;
    std::cout << "{\"workers\":" << workers << ",\"wallNs\":\"" << elapsed << "\",\"processCpuSeconds\":";
    if (cpuStart == static_cast<std::clock_t>(-1) || cpuStop == static_cast<std::clock_t>(-1))
        std::cout << "null";
    else std::cout << static_cast<double>(cpuStop-cpuStart)/CLOCKS_PER_SEC;
    std::cout << ",\"checksum\":\"" << checksum << "\",\"cycles\":";
    cycles.print(); std::cout << ",\"instructions\":"; instructions.print(); std::cout << "}\n";
    return checksum;
}
std::uint64_t argument(const char* text, std::uint64_t maximum) {
    std::string value(text);
    if (value.empty() || value.find_first_not_of("0123456789") != std::string::npos)
        throw std::invalid_argument("expected positive integer");
    auto n = std::stoull(value);
    if (n == 0 || n > maximum) throw std::invalid_argument("argument outside range");
    return n;
}
int main(int argc, char** argv) {
    try {
        if (argc > 3) throw std::invalid_argument("usage: geo-probe [iterations] [workers]");
        auto n = argc > 1 ? argument(argv[1],1000000000) : 10000000;
        auto workers = static_cast<unsigned>(argc > 2 ? argument(argv[2],64) : 4);
        for (int run = 0; run < 3; ++run) {
            auto serial = trial(n,1);
            auto parallel = trial(n,workers);
            if (serial != parallel) throw std::runtime_error("checksum mismatch");
        }
        return 0;
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
