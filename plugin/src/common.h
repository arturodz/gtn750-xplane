// Shared helpers for the GTN 750 X-Plane plugin.
#pragma once

#include <cmath>
#include <cstdint>
#include <filesystem>
#include <map>
#include <optional>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "json.hpp"

namespace gtn {

namespace fs = std::filesystem;
using json = nlohmann::ordered_json;

// Error kinds, mirroring how the Python bridge mapped exceptions to HTTP answers.
struct BadRequest : std::runtime_error {  // ValueError: 400
    using std::runtime_error::runtime_error;
};
struct Conflict : std::runtime_error {  // RouteConflict: 409 with the message as reason
    using std::runtime_error::runtime_error;
};
struct NotFound : std::runtime_error {  // KeyError / FileNotFoundError on lookups: 404
    using std::runtime_error::runtime_error;
};
struct Unavailable : std::runtime_error {  // OSError, RuntimeError, KeyError: 503
    using std::runtime_error::runtime_error;
};

// Paths: X-Plane hands out UTF-8 strings; keep them UTF-8 on every platform.
inline fs::path u8path(const std::string& s) {
#if defined(__cpp_char8_t)
    return fs::path(std::u8string(s.begin(), s.end()));
#else
    return fs::u8path(s);
#endif
}
inline std::string u8string(const fs::path& p) {
#if defined(__cpp_char8_t)
    auto s = p.u8string();
    return std::string(s.begin(), s.end());
#else
    return p.u8string();
#endif
}

// Python-like string helpers.
std::vector<std::string> split_ws(const std::string& s);                 // str.split()
std::vector<std::string> split(const std::string& s, char sep);          // str.split(sep)
std::vector<std::string> split_lines(const std::string& s);              // str.splitlines()
std::string strip(const std::string& s);                                 // str.strip()
std::string upper(std::string s);
std::string join(const std::vector<std::string>& parts, const std::string& sep, size_t from = 0);
inline bool starts_with(const std::string& s, const std::string& p) { return s.compare(0, p.size(), p) == 0; }
inline bool ends_with(const std::string& s, const std::string& p) {
    return s.size() >= p.size() && s.compare(s.size() - p.size(), p.size(), p) == 0;
}
bool is_digits(const std::string& s);                                    // str.isdigit()
long long to_int(const std::string& s);                                  // int(s), throws BadRequest
double to_float(const std::string& s);                                   // float(s), throws BadRequest
std::string fmt(const char* format, ...);
std::string format_fixed7(double v);                                     // f"{v:.7f}"
double py_round(double v);                                               // round(v): half to even
double py_round(double v, int digits);                                   // round(v, n)
inline long long py_floor_div(long long a, long long b) {
    long long q = a / b;
    if ((a % b != 0) && ((a < 0) != (b < 0))) --q;
    return q;
}
std::string read_file(const fs::path& path);                             // throws Unavailable
bool write_file(const fs::path& path, const std::string& content);
std::string sha256_hex(const std::string& data);
double now_seconds();                                                    // monotonic clock

}  // namespace gtn
