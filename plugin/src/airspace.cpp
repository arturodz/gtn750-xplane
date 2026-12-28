// OpenAir airspace files and the Nearest Airspace list. The format: http://www.winpilot.com/usersguide/userairspace.asp
#include "airspace.h"

#include <algorithm>
#include <cctype>
#include <regex>
#include <set>

namespace gtn {

namespace {

constexpr double PI = 3.14159265358979323846;
constexpr double RAD = PI / 180;
constexpr double BUFFER_FT = 200;   // vertical margin of the alerts, as the unit's default
constexpr double NEAR_NM = 2;       // "within 2 NM"
constexpr double AHEAD_MIN = 10;    // "ahead, less than 10 minutes"

std::string lower(std::string s) {
    for (auto& c : s) c = char(std::tolower((unsigned char)c));
    return s;
}

bool is_utf8(const std::string& bytes) {
    for (size_t i = 0; i < bytes.size();) {
        unsigned char c = bytes[i++];
        int more = c < 0x80 ? 0 : c >= 0xC2 && c < 0xE0 ? 1 : c >= 0xE0 && c < 0xF0 ? 2 : c >= 0xF0 && c < 0xF5 ? 3 : -1;
        if (more < 0) return false;
        for (; more > 0; --more, ++i)
            if (i >= bytes.size() || (static_cast<unsigned char>(bytes[i]) & 0xC0) != 0x80) return false;
    }
    return true;
}

// UTF-8 files as they are, others as Windows-1252; Latin-1 for the bytes that differ, which only affects a few
// punctuation marks.
std::string to_utf8(const std::string& bytes) {
    if (starts_with(bytes, "\xEF\xBB\xBF")) return bytes.substr(3);
    if (is_utf8(bytes)) return bytes;
    std::string out;
    out.reserve(bytes.size());
    for (unsigned char c : bytes) {
        if (c < 0x80) {
            out += char(c);
        } else {
            out += char(0xC0 | (c >> 6));
            out += char(0x80 | (c & 0x3F));
        }
    }
    return out;
}

double wrap180(double d) {
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return d;
}

// Flat-earth offsets are fine at airspace sizes (an arc is a few tens of miles at most).
std::pair<double, double> offset(double lat, double lon, double bearing, double nm) {
    double c = std::max(std::cos(lat * RAD), 1e-6);
    return {lat + nm * std::cos(bearing * RAD) / 60, wrap180(lon + nm * std::sin(bearing * RAD) / (60 * c))};
}
std::pair<double, double> bearing_distance(double lat, double lon, double lat2, double lon2) {
    double x = wrap180(lon2 - lon) * 60 * std::cos(lat * RAD), y = (lat2 - lat) * 60;
    return {std::fmod(std::atan2(x, y) / RAD + 360, 360), std::hypot(x, y)};
}

void arc(std::vector<std::pair<double, double>>& pts, std::pair<double, double> center, double nm, double from, double to, bool clockwise) {
    double sweep = clockwise ? std::fmod(to - from + 720, 360) : -std::fmod(from - to + 720, 360);
    if (std::abs(sweep) < 1e-9) sweep = clockwise ? 360 : -360;
    int steps = std::max(2, int(std::ceil(std::abs(sweep) / 5)));
    for (int i = 0; i <= steps; ++i) pts.push_back(offset(center.first, center.second, from + sweep * i / steps, nm));
}

std::string class_name(const std::string& cls) {
    static const std::map<std::string, std::string> names = {
        {"R", "Restricted"}, {"P", "Prohibited"}, {"Q", "Danger"}, {"W", "Warning"}, {"MOA", "MOA"}, {"CTR", "Control Zone"},
        {"TMZ", "TMZ"}, {"RMZ", "RMZ"}, {"TRA", "TRA"}, {"TSA", "TSA"}, {"GP", "Glider Prohibited"}, {"ALERT", "Alert"},
        {"TFR", "TFR"}, {"FIR", "FIR"}, {"UIR", "UIR"}, {"ATZ", "ATZ"}, {"TMA", "TMA"}, {"CTA", "CTA"}};
    if (cls.size() == 1 && cls[0] >= 'A' && cls[0] <= 'G') return "Class " + cls;
    auto it = names.find(cls);
    return it != names.end() ? it->second : cls;
}

std::string limit_text(const Airspace::Limit& l) {
    if (l.unlimited) return "UNL";
    if (l.fl) return fmt("FL%03d", int(std::lround(l.ft / 100)));
    if (l.agl && l.ft == 0) return "SFC";
    return fmt("%lld %s", (long long)std::llround(l.ft), l.agl ? "AGL" : "MSL");
}

// The limit in feet MSL at the aircraft; AGL limits need the ground height there (taken as sea level when unknown).
double limit_msl(const Airspace::Limit& l, const Aircraft& a) {
    if (l.unlimited) return 1e9;
    if (!l.agl) return l.ft;
    return l.ft + (a.agl ? a.ft - *a.agl : 0);
}

}  // namespace

Airspace::Limit parse_limit(const std::string& text) {
    Airspace::Limit l;
    std::string t = upper(strip(text));
    if (t.empty()) return l;
    if (starts_with(t, "UNL") || t == "UNLIMITED") {
        l.unlimited = true;
        return l;
    }
    if (t == "SFC" || t == "GND" || t == "SURFACE" || starts_with(t, "SFC ") || starts_with(t, "GND ")) {
        l.agl = true;
        return l;
    }
    static const std::regex fl_re(R"(^FL\s*(\d+(?:\.\d+)?))");
    static const std::regex num_re(R"(^(-?\d+(?:\.\d+)?)\s*(FT|F|M)?\b\s*(.*)$)");
    std::smatch m;
    if (std::regex_search(t, m, fl_re)) {
        l.fl = true;
        l.ft = std::stod(m[1].str()) * 100;
        return l;
    }
    if (std::regex_match(t, m, num_re)) {
        l.ft = std::stod(m[1].str()) * (m[2].str() == "M" ? 1 / 0.3048 : 1);
        std::string ref = m[3].str();
        l.agl = ref.find("AGL") != std::string::npos || ref.find("AGND") != std::string::npos || ref.find("SFC") != std::string::npos ||
                ref.find("GND") != std::string::npos;
    }
    return l;
}

std::optional<std::pair<double, double>> parse_coordinate(const std::string& text) {
    static const std::regex re(R"(([0-9][0-9:.]*)\s*([NS])\s*,?\s*([0-9][0-9:.]*)\s*([EW]))", std::regex::icase);
    std::smatch m;
    std::string t = text;
    if (!std::regex_search(t, m, re)) return std::nullopt;
    auto value = [](const std::string& s) {
        double v = 0, scale = 1;
        for (auto& part : split(s, ':')) {
            if (part.empty()) continue;
            v += std::stod(part) * scale;
            scale /= 60;
        }
        return v;
    };
    double lat = value(m[1].str()), lon = value(m[3].str());
    if (std::toupper((unsigned char)m[2].str()[0]) == 'S') lat = -lat;
    if (std::toupper((unsigned char)m[4].str()[0]) == 'W') lon = -lon;
    if (std::abs(lat) > 90 || std::abs(lon) > 180) return std::nullopt;
    return std::pair{lat, lon};
}

std::vector<Airspace> parse_openair(const std::string& bytes) {
    std::vector<Airspace> out;
    std::optional<Airspace> cur;
    std::optional<std::pair<double, double>> center;
    bool clockwise = true;
    auto finish = [&] {
        if (cur && cur->points.size() >= 3) {
            for (auto [lat, lon] : cur->points) {
                cur->min_lat = std::min(cur->min_lat, lat), cur->max_lat = std::max(cur->max_lat, lat);
                cur->min_lon = std::min(cur->min_lon, lon), cur->max_lon = std::max(cur->max_lon, lon);
            }
            out.push_back(std::move(*cur));
        }
        cur.reset();
    };
    static const std::regex coord_re(R"([0-9][0-9:.]*\s*[NSns]\s*,?\s*[0-9][0-9:.]*\s*[EWew])");
    for (std::string line : split_lines(to_utf8(bytes))) {
        line = strip(line);
        if (line.empty() || line[0] == '*') continue;
        size_t space = line.find_first_of(" \t");
        std::string key = upper(line.substr(0, space)), rest = space == std::string::npos ? "" : strip(line.substr(space + 1));
        try {
            if (key == "AC") {
                finish();
                cur = Airspace{};
                cur->cls = upper(rest);
                center.reset();
                clockwise = true;
                continue;
            }
            if (!cur) continue;
            if (key == "AN") {
                cur->name = rest;
            } else if (key == "AL") {
                cur->floor = parse_limit(rest);
            } else if (key == "AH") {
                cur->ceiling = parse_limit(rest);
            } else if (key == "AF") {
                cur->freq = rest;
            } else if (key == "AG") {
                cur->station = rest;
            } else if (key == "V") {
                std::string v = upper(rest);
                v.erase(std::remove_if(v.begin(), v.end(), [](char c) { return c == ' '; }), v.end());
                if (starts_with(v, "X=")) center = parse_coordinate(rest.substr(rest.find('=') + 1));
                else if (starts_with(v, "D=")) clockwise = v.size() < 3 || v[2] != '-';
            } else if (key == "DP") {
                if (auto p = parse_coordinate(rest)) cur->points.push_back(*p);
            } else if (key == "DA" && center) {
                auto f = split(rest, ',');
                if (f.size() == 3) arc(cur->points, *center, std::stod(strip(f[0])), std::stod(strip(f[1])), std::stod(strip(f[2])), clockwise);
            } else if (key == "DB" && center) {
                std::vector<std::pair<double, double>> ends;
                for (std::sregex_iterator it(rest.begin(), rest.end(), coord_re), end; it != end; ++it)
                    if (auto p = parse_coordinate(it->str())) ends.push_back(*p);
                if (ends.size() == 2) {
                    auto [b1, r1] = bearing_distance(center->first, center->second, ends[0].first, ends[0].second);
                    auto [b2, r2] = bearing_distance(center->first, center->second, ends[1].first, ends[1].second);
                    (void)r2;
                    cur->points.push_back(ends[0]);
                    std::vector<std::pair<double, double>> mid;
                    arc(mid, *center, r1, b1, b2, clockwise);
                    if (mid.size() > 2) cur->points.insert(cur->points.end(), mid.begin() + 1, mid.end() - 1);
                    cur->points.push_back(ends[1]);
                }
            } else if (key == "DC" && center) {
                arc(cur->points, *center, std::stod(rest), 0, 360, true);
                cur->points.pop_back();
            }
        } catch (const std::exception&) {
            // A malformed line is skipped, like other readers of the format do.
        }
    }
    finish();
    return out;
}

Airspaces::Airspaces(fs::path install) : install_(std::move(install)) {}

std::vector<fs::path> Airspaces::folders() const {
    // The user's own files first, so a corrected copy of a file in Custom Data wins over X-Plane's.
    std::vector<fs::path> out;
    for (auto parent : {install_ / "Custom Data", install_ / "Resources" / "default data"}) {
        std::error_code ec;
        for (fs::directory_iterator it(parent, ec), end; !ec && it != end; it.increment(ec))
            if (lower(u8string(it->path().filename())) == "airspaces" && it->is_directory(ec)) out.push_back(it->path());
    }
    return out;
}

void Airspaces::reload_if_changed() {
    double now = now_seconds();
    if (now - checked_ < 10) return;
    checked_ = now;
    std::vector<fs::path> files;
    std::set<std::string> seen;
    std::string stamp;
    for (auto& folder : folders()) {
        std::vector<fs::path> here;
        std::error_code ec;
        for (fs::directory_iterator it(folder, ec), end; !ec && it != end; it.increment(ec))
            if (it->is_regular_file(ec) && lower(u8string(it->path().extension())) == ".txt") here.push_back(it->path());
        std::sort(here.begin(), here.end());
        for (auto& f : here) {
            if (!seen.insert(lower(u8string(f.filename()))).second) continue;
            files.push_back(f);
            auto size = fs::file_size(f, ec);
            auto time = fs::last_write_time(f, ec).time_since_epoch().count();
            stamp += u8string(f) + fmt("|%lld|%lld\n", (long long)size, (long long)time);
        }
    }
    if (stamp == stamp_) return;
    std::vector<Airspace> spaces;
    for (auto& f : files) {
        try {
            auto parsed = parse_openair(read_file(f));
            spaces.insert(spaces.end(), std::make_move_iterator(parsed.begin()), std::make_move_iterator(parsed.end()));
        } catch (const std::exception&) {
        }
    }
    spaces_ = std::move(spaces);
    stamp_ = stamp;
}

json Airspaces::nearest(const Aircraft& a, double range_nm, size_t limit) {
    std::lock_guard<std::mutex> lock(mutex_);
    reload_if_changed();
    const double c = std::max(std::cos(a.lat * RAD), 1e-6);
    const double dlat = range_nm / 60, dlon = std::min(180.0, range_nm / (60 * c));
    const double tx = std::sin(a.track * RAD), ty = std::cos(a.track * RAD);
    const bool moving = a.gs >= 30;
    struct Row {
        int rank;
        double nm;
        json value;
    };
    std::vector<Row> rows;
    for (const auto& s : spaces_) {
        if (s.max_lat < a.lat - dlat || s.min_lat > a.lat + dlat) continue;
        if (std::abs(wrap180(s.min_lon - a.lon)) > dlon && std::abs(wrap180(s.max_lon - a.lon)) > dlon &&
            !(wrap180(s.min_lon - a.lon) < 0 && wrap180(s.max_lon - a.lon) > 0))
            continue;
        // The boundary in miles east (x) and north (y) of the aircraft.
        bool inside = false;
        double best = 1e18, bx = 0, by = 0, ahead = 1e18;
        size_t n = s.points.size();
        for (size_t i = 0, j = n - 1; i < n; j = i++) {
            double x1 = wrap180(s.points[j].second - a.lon) * 60 * c, y1 = (s.points[j].first - a.lat) * 60;
            double x2 = wrap180(s.points[i].second - a.lon) * 60 * c, y2 = (s.points[i].first - a.lat) * 60;
            if ((y1 > 0) != (y2 > 0) && 0 < x1 + (x2 - x1) * (0 - y1) / (y2 - y1)) inside = !inside;
            double ex = x2 - x1, ey = y2 - y1, len = ex * ex + ey * ey;
            double t = len > 0 ? std::clamp(-(x1 * ex + y1 * ey) / len, 0.0, 1.0) : 0;
            double px = x1 + t * ex, py = y1 + t * ey, d = px * px + py * py;
            if (d < best) best = d, bx = px, by = py;
            // Where the track line crosses this edge: aircraft + u * track = p1 + v * edge.
            double den = tx * ey - ty * ex;
            if (std::abs(den) > 1e-12) {
                double u = (x1 * ey - y1 * ex) / den, v = (x1 * ty - y1 * tx) / den;
                if (u > 0 && v >= 0 && v <= 1) ahead = std::min(ahead, u);
            }
        }
        double nm = inside ? 0 : std::sqrt(best);
        if (nm > range_nm) continue;
        double floor = limit_msl(s.floor, a), ceiling = limit_msl(s.ceiling, a);
        int vertical = a.ft < floor - BUFFER_FT ? -1 : a.ft > ceiling + BUFFER_FT ? 1 : 0;  // below, within, above
        std::optional<double> minutes;
        if (!inside && moving && ahead / a.gs * 60 <= AHEAD_MIN) minutes = ahead / a.gs * 60;
        std::string status;
        int rank = 3;
        if (inside || nm < NEAR_NM || minutes) {
            if (vertical) {
                status = vertical < 0 ? "Below" : "Above";
                rank = 2;
            } else if (inside) {
                status = "Inside", rank = 0;
            } else if (minutes && nm < NEAR_NM) {
                status = "Near & Ahead", rank = 1;
            } else if (minutes) {
                status = *minutes < 1 ? "Ahead < 1 min" : fmt("Ahead %d min", int(std::lround(*minutes)));
                rank = 1;
            } else {
                status = "Within 2 NM", rank = 1;
            }
        }
        json row = {{"name", s.name}, {"type", class_name(s.cls)}, {"cls", s.cls}, {"floor", limit_text(s.floor)}, {"ceiling", limit_text(s.ceiling)},
                    {"nm", py_round(nm, 1)}, {"brg", nullptr}, {"status", status}, {"alert", rank < 2}};
        if (!inside) row["brg"] = py_round(std::fmod(std::atan2(bx, by) / RAD + 360, 360), 1);
        if (minutes) row["minutes"] = py_round(*minutes, 1);
        if (!s.freq.empty()) row["freq"] = s.freq;
        if (!s.station.empty()) row["station"] = s.station;
        rows.push_back({rank, nm, std::move(row)});
    }
    // Alerts first (inside, then ahead or near), then everything else by distance.
    // Alerts first (inside, then ahead or near), then everything else by distance.
    std::stable_sort(rows.begin(), rows.end(), [](const Row& x, const Row& y) {
        return std::pair(std::min(x.rank, 2), x.nm) < std::pair(std::min(y.rank, 2), y.nm);
    });
    json list = json::array();
    for (size_t i = 0; i < rows.size() && i < limit; ++i) list.push_back(std::move(rows[i].value));
    return json{{"files", !stamp_.empty()}, {"airspaces", std::move(list)}};
}

}  // namespace gtn
