// Everything that talks to X-Plane. XPLM calls are only legal on X-Plane's main thread, so the web
// server threads hand work to the flight loop through MainThread and read sampled feeds.
#pragma once

#include <atomic>
#include <condition_variable>
#include <deque>
#include <functional>
#include <future>
#include <memory>
#include <mutex>

#include "common.h"

namespace gtn {

class MainThread {
public:
    // Run fn on the main thread and wait for its result (or exception). Captures must be by value.
    // A call that times out is cancelled: fn never runs later, so a retry cannot apply it twice.
    template <typename F>
    auto call(F fn, double timeout = 3.0) -> decltype(fn()) {
        using R = decltype(fn());
        enum : int { Pending, Running, Cancelled };
        auto promise = std::make_shared<std::promise<R>>();
        auto state = std::make_shared<std::atomic<int>>(Pending);
        auto future = promise->get_future();
        Task task;
        task.run = [promise, state, fn]() mutable {
            int expected = Pending;
            if (!state->compare_exchange_strong(expected, Running)) return;  // timed out or plugin stopping
            try {
                if constexpr (std::is_void_v<R>) {
                    fn();
                    promise->set_value();
                } else {
                    promise->set_value(fn());
                }
            } catch (...) {
                promise->set_exception(std::current_exception());
            }
        };
        task.cancel = [promise, state] {
            int expected = Pending;
            if (state->compare_exchange_strong(expected, Cancelled))
                promise->set_exception(std::make_exception_ptr(Unavailable("Plugin is stopping")));
        };
        post(std::move(task));
        if (future.wait_for(std::chrono::duration<double>(timeout)) != std::future_status::ready) {
            int expected = Pending;
            if (state->compare_exchange_strong(expected, Cancelled)) throw Unavailable("X-Plane did not respond");
            // Already running on the main thread: it finishes promptly, so take its result.
        }
        return future.get();
    }
    struct Task {
        std::function<void()> run;
        std::function<void()> cancel;  // called instead of run when the plugin stops first
    };
    void post(Task task);
    void pump();  // flight loop: run queued tasks
    void stop();  // plugin disabled: refuse new work and release every waiting caller at once
    void start();

private:
    std::mutex mutex_;
    std::deque<Task> tasks_;
    bool running_ = false;
};

MainThread& main_thread();

// X-Plane's log may only be written from the main thread: other threads queue their lines,
// and the flight loop (and enable / disable) writes them out.
void log(const std::string& message);
void flush_log();  // main thread

// --- main-thread-only dataref helpers
namespace xp {
bool has(const std::string& name);
double number(const std::string& name);         // scalar, or element 0 of an array; throws Unavailable if missing
json value(const std::string& name);            // like the X-Plane web API: int, float, list or (bytes) string
std::string text(const std::string& name);      // byte dataref up to the first NUL
void set_number(const std::string& name, double v);
void command(const std::string& name);          // XPLMCommandOnce
bool has_command(const std::string& name);
std::string matching_refs(const std::string& part);  // aircraft (non-sim/) datarefs whose name contains part, with values
std::string aircraft_file();                    // file name of the user aircraft (.acf)
void forget();                                  // drop cached handles (aircraft change)
}  // namespace xp

// --- sampled telemetry feeds, shared by every display (cockpit.Feed)
class Feed {
public:
    using Names = std::vector<std::pair<std::string, std::string>>;  // key, dataref
    Feed(std::function<Names()> names, std::function<json()> extra, double extra_period, bool only_available);
    json read();               // any thread; waits up to 1 s for a fresh sample
    void sample(double now);   // main thread, every frame

private:
    std::function<Names()> names_fn_;
    std::function<json()> extra_fn_;
    double extra_period_;
    bool only_available_;
    std::mutex mutex_;
    std::condition_variable cv_;
    json snapshot_;
    double received_ = 0, requested_ = -100, next_sample_ = 0, extra_due_ = 0;
    bool active_ = false;
    Names names_;
    json extra_;
};

// cockpit.py
namespace cockpit {
json state();
json g5_state();
json radio_state();
json engine_monitor(const fs::path& install);
json engines_state(const fs::path& install);  // every engine, for the engine panel
json traffic();                               // nearby aircraft from X-Plane's TCAS targets
void control(const std::string& action, const json& value);
void command(const std::string& name);
double read(const std::string& key);  // a REFS entry, read now on the main thread
void sample(double now);              // main thread
std::string ref(const std::string& key);
}  // namespace cockpit

// GTNTraining.lua: the bridge to the GPS flight plan.
namespace fms {
struct Snapshot {
    bool valid = false;
    std::string route;       // route.txt: FMS text, "\n--GPS--\n", native rows
    std::string transition;  // transition.txt
    std::optional<std::string> direct;  // direct.txt: the active Direct-To ("id lat lon"), kept across plugin reloads
};
Snapshot snapshot();                                      // any thread
void sync();                                              // main thread
void new_flight();                                        // main thread: a flight was loaded, forget the Direct-To
void request(std::vector<std::string> args, const std::string& expected = "", const std::string& next_plan = "");  // any thread
void set_output_folder(const fs::path& folder);
}  // namespace fms

}  // namespace gtn
