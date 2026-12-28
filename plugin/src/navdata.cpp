// Port of navdata.py and navigation.py. Behaviour follows the Python bridge line by line so that the
// web panel sees the same answers; comments name the Python function each part comes from.
#include "navdata.h"

#include <algorithm>
#include <cctype>
#include <deque>
#include <fstream>
#include <regex>

namespace gtn {

namespace {
const double PI = 3.14159265358979323846;
double rad(double d) { return d * PI / 180; }
double deg(double r) { return r * 180 / PI; }

json latlon(double a, double b) { return json::array({a, b}); }

// Read a text file line by line without decoding (X-Plane data is ASCII with occasional Latin-1/UTF-8 names).
template <typename F>
void each_line(const fs::path& path, F&& fn) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw Unavailable("Cannot read " + u8string(path));
    std::string line;
    while (std::getline(in, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        fn(line);
    }
}

bool in_list(const std::string& s, std::initializer_list<const char*> items) {
    for (auto* i : items)
        if (s == i) return true;
    return false;
}

const std::regex& airport_code_re() {
    static const std::regex re("[A-Z0-9]{2,7}");
    return re;
}

double json_num(const json& v) {
    if (v.is_number()) return v.get<double>();
    if (v.is_string()) return to_float(v.get<std::string>());
    throw Unavailable("Expected a number");
}

bool json_is_int(const json& v) { return v.is_number_integer(); }
}  // namespace

// ------------------------------------------------------------------------------------------- FieldMap

const std::string* FieldMap::get(const std::string& k) const {
    for (auto& kv : items)
        if (kv.first == k) return &kv.second;
    return nullptr;
}
std::string FieldMap::value(const std::string& k, const std::string& fallback) const {
    auto* v = get(k);
    return v ? *v : fallback;
}
void FieldMap::set(const std::string& k, const std::string& v) {
    for (auto& kv : items)
        if (kv.first == k) {
            kv.second = v;
            return;
        }
    items.emplace_back(k, v);
}
void FieldMap::pop(const std::string& k) {
    items.erase(std::remove_if(items.begin(), items.end(), [&](auto& kv) { return kv.first == k; }), items.end());
}

// ------------------------------------------------------------------------------------------- helpers

double nm_distance(double a, double b, double c, double d) {
    double lat = rad(a), dest = rad(c);
    double h = std::pow(std::sin((dest - lat) / 2), 2) + std::cos(lat) * std::cos(dest) * std::pow(std::sin(rad(d - b) / 2), 2);
    return 6880.13 * std::asin(std::sqrt(std::min(1.0, h)));
}

static double feet(double a, double b, double c, double d) {
    a = rad(a);
    c = rad(c);
    double h = std::pow(std::sin((c - a) / 2), 2) + std::cos(a) * std::cos(c) * std::pow(std::sin(rad(d - b) / 2), 2);
    return 6880.13 * 6076.115 * std::asin(std::sqrt(std::min(1.0, h)));
}

double degrees_arinc(const std::string& value) {
    if (value.empty()) throw BadRequest("Invalid coordinate");
    size_t sp = (value[0] == 'N' || value[0] == 'S') ? 3 : 4;
    if (value.size() < sp + 2) throw BadRequest("Invalid coordinate");
    double result = double(to_int(value.substr(1, sp - 1))) + double(to_int(value.substr(sp, 2))) / 60 +
                    double(to_int(value.substr(sp + 2))) / 360000;
    return (value[0] == 'S' || value[0] == 'W') ? -result : result;
}

json Airport::to_json(bool withOffset) const {
    json j;
    j["name"] = name;
    j["frequencies"] = frequencies;
    if (withOffset && aptOffset >= 0) j["aptOffset"] = aptOffset;
    if (!aptType.empty()) j["aptType"] = aptType;
    if (elevation) j["elevation"] = *elevation;
    if (!runwayEnds.empty()) {
        json ends = json::array();
        for (auto& e : runwayEnds) ends.push_back(json::array({e[0], e[1], e[2], e[3]}));
        j["runwayEnds"] = ends;
        j["runways"] = runways;
    }
    if (datum_lat) j["datum_lat"] = *datum_lat;
    if (datum_lon) j["datum_lon"] = *datum_lon;
    for (auto& kv : extra) j[kv.first] = kv.second;
    return j;
}

json parse_leg(const std::vector<std::string>& f) {
    auto at = [&](size_t i) -> std::string { return i < f.size() ? f[i] : std::string(); };
    std::string desc = strip(at(22)), low = strip(at(23)), high = strip(at(24));
    std::string constraint;
    // Altitudes are feet ("03000") or flight levels ("FL180").
    auto level = [](const std::string& s) { return s.size() == 5 && starts_with(s, "FL") && is_digits(s.substr(2)); };
    auto altitude = [&](const std::string& s) { return level(s) ? s : std::to_string(to_int(s)); };
    if ((is_digits(low) || level(low)) && in_list(desc, {"", "+", "-", "B"})) {
        if (desc == "B" && (is_digits(high) || level(high)))
            constraint = altitude(high) + "\xE2\x80\x93" + altitude(low);
        else
            constraint = desc + altitude(low);
        if (!level(low)) constraint += " ft";
    }
    std::string type = strip(at(11));
    std::string f8 = at(8);
    json leg;
    leg["constraint"] = constraint;
    leg["fix"] = strip(at(4));
    leg["type"] = type;
    leg["role"] = strip(f8.size() > 3 ? f8.substr(3, 1) : std::string());
    leg["region"] = strip(at(5));
    std::string course = strip(at(20)), length = strip(at(21)), turn = strip(at(9));
    if (is_digits(course.substr(0, 4)) && !ends_with(course, "T")) leg["course"] = double(to_int(course.substr(0, 4))) / 10;
    if (turn == "L" || turn == "R") leg["turn"] = turn;
    if (in_list(type, {"HM", "HF", "HA"})) {
        leg["turn"] = turn == "L" ? "L" : "R";
        if (length.size() > 1 && is_digits(length.substr(1))) {
            try {
                if (length[0] == 'T')
                    leg["minutes"] = double(to_int(length.substr(1))) / 10;
                else
                    leg["nm"] = double(to_int(length)) / 10;
            } catch (const BadRequest&) {
            }
        }
    } else if (is_digits(length) && in_list(type, {"CF", "FC", "FD", "PI", "CD", "VD", "CR", "VR"})) {
        leg["dist"] = double(to_int(length)) / 10;
    }
    if ((is_digits(low) || level(low)) && in_list(type, {"CA", "VA", "FA", "HA", "CI", "VI", "VM"}))
        leg["altitude"] = level(low) ? to_int(low.substr(2)) * 100 : to_int(low);
    if (type == "RF" && is_digits(strip(at(17)))) {
        leg["radius"] = double(to_int(at(17))) / 1000;
        if (f.size() > 31) leg["center"] = json{{"id", strip(at(30))}, {"region", strip(at(31))}};
    }
    if (type == "AF" && is_digits(strip(at(18))) && is_digits(strip(at(19)))) {
        leg["navaid"] = json{{"id", strip(at(13))}, {"region", strip(at(14))}};
        leg["theta"] = double(to_int(at(18))) / 10;
        leg["radius"] = double(to_int(at(19))) / 10;
    }
    if (!strip(at(13)).empty() && in_list(type, {"CF", "FC", "FD", "PI"}) && !leg.contains("navaid"))
        leg["navaid"] = json{{"id", strip(at(13))}, {"region", strip(at(14))}};
    return leg;
}

json read_runways(const std::vector<std::string>& lines) {
    json runways = json::object();
    for (auto& line : lines) {
        if (!starts_with(line, "RWY:")) continue;
        auto parts = split(line, ';');
        if (parts.size() < 2) continue;
        auto coord = split(parts[1], ',');
        if (coord.size() < 2) continue;
        std::string name = strip(split(line, ',')[0].substr(4));
        runways[name] = latlon(degrees_arinc(coord[0]), degrees_arinc(coord[1]));
    }
    return runways;
}

// ------------------------------------------------------------------------------------------- Nav

Nav::Nav(fs::path install) : install_(std::move(install)) {}

void Nav::clear() {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    airports_loaded_ = fixes_loaded_ = points_loaded_ = airways_loaded_ = false;
    apt_tiles_loaded_ = nav_tiles_loaded_ = false;
    airports_.clear();
    airport_pos_.clear();
    fixes_.clear();
    navaids_.clear();
    points_.clear();
    frequencies_.clear();
    procedures_.clear();
    terminals_.clear();
    summaries_.clear();
    airways_.clear();
    awy_point_order_.clear();
    awy_points_.clear();
    apt_tiles_.clear();
    nav_tiles_.clear();
}

bool Nav::reload_if_changed() {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    std::error_code ec;
    fs::path file;
    try {
        file = directory() / "earth_fix.dat";
    } catch (const std::exception&) {
        return false;
    }
    auto t = fs::last_write_time(file, ec);
    if (ec) return false;
    long long stamp = (long long)t.time_since_epoch().count();
    bool changed = cycle_stamp_ && *cycle_stamp_ != stamp;
    if (changed) clear();
    cycle_stamp_ = stamp;
    return changed;
}

fs::path Nav::directory() {
    fs::path custom = install_ / "Custom Data";
    std::error_code ec;
    if (fs::exists(custom / "earth_424.dat", ec)) throw BadRequest("Single-file ARINC override is unsupported");
    return fs::exists(custom / "earth_fix.dat", ec) ? custom : install_ / "Resources" / "default data";
}

void Nav::load_airports() {
    if (airports_loaded_) return;
    airports_.clear();
    airport_pos_.clear();
    auto put = [&](const std::string& ident, std::shared_ptr<Airport> a) {
        auto it = airport_pos_.find(ident);
        if (it != airport_pos_.end())
            airports_[it->second].second = std::move(a);
        else {
            airport_pos_[ident] = airports_.size();
            airports_.emplace_back(ident, std::move(a));
        }
    };
    fs::path apt = install_ / "Global Scenery" / "Global Airports" / "Earth nav data" / "apt.dat";
    std::ifstream in(apt, std::ios::binary);
    if (!in) throw Unavailable("apt.dat unavailable");
    std::shared_ptr<Airport> airport;
    long long offset = 0;
    std::string line;
    while (std::getline(in, line)) {
        long long start = offset;
        offset += (long long)line.size() + (in.eof() ? 0 : 1);
        if (!(starts_with(line, "1 ") || starts_with(line, "16 ") || starts_with(line, "17 ") || starts_with(line, "100 ") ||
              starts_with(line, "1302 ") || starts_with(line, "105")))
            continue;
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (starts_with(line, "1 ") || starts_with(line, "16 ") || starts_with(line, "17 ")) {
            auto v = split_ws(line);
            if (v.size() < 5) continue;
            airport = std::make_shared<Airport>();
            airport->name = join(v, " ", 5);
            airport->aptOffset = start;
            airport->aptType = v[0];
            std::string e = v[1];
            std::string digits = e.substr(e.find_first_not_of('-') == std::string::npos ? e.size() : e.find_first_not_of('-'));
            if (is_digits(digits)) airport->elevation = to_int(e);
            put(v[4], airport);
        } else if (airport && (starts_with(line, "1302 datum_lat ") || starts_with(line, "1302 datum_lon "))) {
            auto v = split_ws(line);
            if (v.size() < 3) continue;
            try {
                double value = to_float(v[2]);
                (v[1] == "datum_lat" ? airport->datum_lat : airport->datum_lon) = value;
            } catch (const BadRequest&) {
            }
        } else if (airport && starts_with(line, "100 ")) {
            auto f = split_ws(line);
            if (f.size() < 20) continue;
            try {
                std::array<double, 4> ends{to_float(f[9]), to_float(f[10]), to_float(f[18]), to_float(f[19])};
                json rw;
                rw["ids"] = json::array({f[8], f[17]});
                rw["width"] = (long long)py_round(to_float(f[1]) / .3048);
                rw["surface"] = to_int(f[2]);
                rw["length"] = (long long)py_round(feet(ends[0], ends[1], ends[2], ends[3]));
                airport->runwayEnds.push_back(ends);
                airport->runways.push_back(rw);
            } catch (const BadRequest&) {
            }
        } else if (airport && (starts_with(line, "1302 city ") || starts_with(line, "1302 state ") || starts_with(line, "1302 country "))) {
            size_t a = line.find(' '), b = line.find(' ', a + 1);
            std::string key = line.substr(a + 1, b - a - 1), value = line.substr(b + 1);
            // The country row is "PAN Panama": drop the code.
            if (key == "country" && value.find(' ') != std::string::npos) value = value.substr(value.find(' ') + 1);
            bool found = false;
            for (auto& kv : airport->extra)
                if (kv.first == key) kv.second = value, found = true;
            if (!found) airport->extra.emplace_back(key, value);
        } else if (airport && starts_with(line, "1302 icao_code ")) {
            auto v = split_ws(line);
            if (v.size() >= 3) put(v[2], airport);
        } else if (airport && line.size() > 4 && starts_with(line, "105") && line[3] >= '0' && line[3] <= '6' && line[4] == ' ') {
            auto v = split_ws(line);
            if (v.size() < 2) continue;
            try {
                airport->frequencies.push_back(json{{"khz", to_int(v[1])}, {"label", join(v, " ", 2)}});
            } catch (const BadRequest&) {
            }
        }
    }
    std::error_code ec;
    fs::path cifp = directory() / "CIFP";
    std::vector<std::string> stems;
    for (fs::directory_iterator it(cifp, ec), end; !ec && it != end; it.increment(ec)) {
        if (it->path().extension() == ".dat") stems.push_back(u8string(it->path().stem()));
    }
    std::sort(stems.begin(), stems.end());
    for (auto& stem : stems) {
        if (airport_pos_.count(stem)) continue;
        auto a = std::make_shared<Airport>();
        a->name = stem;
        put(stem, a);
    }
    airports_loaded_ = true;
}

const Nav::AirportIndex& Nav::airports() {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    load_airports();
    return airports_;
}

std::shared_ptr<Airport> Nav::airport(const std::string& ident) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    load_airports();
    auto it = airport_pos_.find(ident);
    return it == airport_pos_.end() ? nullptr : airports_[it->second].second;
}

json Nav::airport_list(const std::string& raw) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    load_airports();
    std::string q = upper(strip(raw));
    std::vector<std::string> matches;
    if (!q.empty())
        for (auto& kv : airports_)
            if (starts_with(kv.first, q) || upper(kv.second->name).find(q) != std::string::npos) matches.push_back(kv.first);
    std::sort(matches.begin(), matches.end(), [&](const std::string& a, const std::string& b) {
        auto key = [&](const std::string& c) { return std::make_tuple(c != q, !starts_with(c, q), c); };
        return key(a) < key(b);
    });
    json out = json::array();
    for (size_t i = 0; i < matches.size() && i < 40; ++i)
        out.push_back(json{{"airport", matches[i]}, {"name", airports_[airport_pos_[matches[i]]].second->name}});
    return out;
}

void Nav::load_fix_index() {
    if (fixes_loaded_) return;
    fixes_.clear();
    navaids_.clear();
    fs::path base = directory();
    bool first = true;
    each_line(base / "earth_fix.dat", [&](const std::string& line) {
        if (first) {
            first = false;
            return;
        }
        auto a = split_ws(line);
        if (a.size() >= 5 && std::string("-0123456789").find(a[0][0]) != std::string::npos && a[1] != "Version") {
            try {
                fixes_[{a[2], a[4]}].emplace_back(a[3], to_float(a[0]), to_float(a[1]));
            } catch (const BadRequest&) {
            }
        }
    });
    each_line(base / "earth_nav.dat", [&](const std::string& line) {
        auto a = split_ws(line);
        if (a.size() >= 10 && in_list(a[0], {"2", "3", "12", "13"})) {
            try {
                navaids_[{a[7], a[9]}].emplace_back(to_float(a[1]), to_float(a[2]));
            } catch (const BadRequest&) {
            }
        }
    });
    fixes_loaded_ = true;
}

json Nav::resolve(const std::string& airport, const std::vector<json*>& legs, const json& runways) {
    load_fix_index();
    std::set<std::pair<std::string, std::string>> refs;
    for (auto* l : legs) refs.insert({(*l)["fix"].get<std::string>(), (*l)["region"].get<std::string>()});
    for (auto* l : legs)
        for (const char* key : {"center", "navaid"})
            if (l->contains(key)) refs.insert({(*l)[key]["id"].get<std::string>(), (*l)[key]["region"].get<std::string>()});
    json coords = runways;
    std::map<std::pair<std::string, std::string>, json> exact;
    for (auto& ref : refs) {
        auto fit = fixes_.find(ref);
        if (fit != fixes_.end())
            for (auto& [area, lat, lon] : fit->second) {
                if (area == airport || area == "ENRT") {
                    if (area == airport || !coords.contains(ref.first)) coords[ref.first] = latlon(lat, lon);
                    if (area == airport || !exact.count(ref)) exact[ref] = latlon(lat, lon);
                }
            }
        auto nit = navaids_.find(ref);
        if (nit != navaids_.end())
            for (auto& [lat, lon] : nit->second) {
                if (!coords.contains(ref.first)) coords[ref.first] = latlon(lat, lon);
                if (!exact.count(ref)) exact[ref] = latlon(lat, lon);
            }
    }
    for (auto* l : legs)
        for (const char* key : {"center", "navaid"}) {
            if (!l->contains(key)) continue;
            json& ref = (*l)[key];
            std::pair<std::string, std::string> k{ref["id"].get<std::string>(), ref["region"].get<std::string>()};
            const json* spot = nullptr;
            if (exact.count(k)) spot = &exact[k];
            else if (coords.contains(k.first)) spot = &coords[k.first];
            if (spot) {
                ref["lat"] = (*spot)[0];
                ref["lon"] = (*spot)[1];
            } else {
                l->erase(key);
            }
        }
    return coords;
}

std::string Nav::cycle_name() {
    std::ifstream in(directory() / "earth_fix.dat", std::ios::binary);
    std::string line;
    std::getline(in, line);
    if (!std::getline(in, line)) return "";
    auto pos = line.find("data cycle ");
    if (pos == std::string::npos) return "";
    std::string rest = line.substr(pos + 11);
    rest = split(rest, ',')[0];
    if (!rest.empty() && rest.back() == '\r') rest.pop_back();
    return rest;
}

json Nav::procedure(const std::string& airport, const std::optional<std::string>& approach) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    std::string cache_key = airport + "\t" + (approach ? "=" + *approach : std::string("*"));
    auto cached = procedures_.find(cache_key);
    if (cached != procedures_.end()) return cached->second;

    auto info = this->airport(airport);
    if (!info || !std::regex_match(airport, airport_code_re())) throw NotFound("Unknown airport");
    fs::path file = directory() / "CIFP" / (airport + ".dat");
    std::error_code ec;
    std::vector<std::string> text;
    if (fs::exists(file, ec)) text = split_lines(read_file(file));
    json runways = read_runways(text);

    // rows: approach -> (common legs, transition -> legs), in file order.
    std::deque<json> store;
    std::vector<std::string> order;
    std::map<std::string, std::pair<std::vector<json*>, std::vector<std::pair<std::string, std::vector<json*>>>>> rows;
    for (auto& line : text) {
        if (!starts_with(line, "APPCH:")) continue;
        auto f = split(line, ',');
        if (f.size() < 4) continue;
        std::string key = strip(f[2]);
        if (!rows.count(key)) order.push_back(key);
        auto& entry = rows[key];
        store.push_back(parse_leg(f));
        json* leg = &store.back();
        if (f[1] == "A") {
            std::string t = strip(f[3]);
            auto it = std::find_if(entry.second.begin(), entry.second.end(), [&](auto& p) { return p.first == t; });
            if (it == entry.second.end()) {
                entry.second.emplace_back(t, std::vector<json*>{});
                it = entry.second.end() - 1;
            }
            it->second.push_back(leg);
        } else {
            entry.first.push_back(leg);
        }
    }
    if (approach && !rows.count(*approach)) throw NotFound("Unknown approach");
    std::string selected = approach ? *approach : (order.empty() ? std::string() : order.front());
    std::vector<json*> common;
    std::vector<std::pair<std::string, std::vector<json*>>> transitions;
    if (rows.count(selected)) {
        common = rows[selected].first;
        transitions = rows[selected].second;
    }
    static const std::regex runway_re("^[A-Z](\\d\\d[LRC]?)(?:-?[A-Z0-9]+)?$");
    std::smatch m;
    std::string runway;
    if (std::regex_match(selected, m, runway_re) && runways.contains("RW" + m[1].str())) runway = "RW" + m[1].str();
    std::vector<json*> legs = common;
    for (auto& t : transitions) legs.insert(legs.end(), t.second.begin(), t.second.end());
    json coords = resolve(airport, legs, runways);

    json out = info->to_json();
    out["airport"] = airport;
    json approaches = json::array();
    for (auto& k : order) approaches.push_back(k);
    out["approaches"] = approaches;
    out["procedure"] = selected;
    out["runway"] = runway;
    json jcommon = json::array();
    for (auto* l : common) jcommon.push_back(*l);
    out["common"] = jcommon;
    json jtrans = json::object();
    for (auto& t : transitions) {
        json arr = json::array();
        for (auto* l : t.second) arr.push_back(*l);
        jtrans[t.first] = arr;
    }
    out["transitions"] = jtrans;
    out["coords"] = coords;
    out["cycle"] = cycle_name();
    std::string faf, mapfix;
    for (auto* l : common)
        if (faf.empty() && (*l)["role"] == "F") faf = (*l)["fix"].get<std::string>();
    for (auto* l : common)
        if (mapfix.empty() && (*l)["role"] == "M") mapfix = (*l)["fix"].get<std::string>();
    out["faf"] = faf;
    out["mapFix"] = mapfix;
    if (procedures_.size() > 128) procedures_.clear();
    procedures_[cache_key] = out;
    return out;
}

// ------------------------------------------------------------------------------------------- navigation.py

const std::vector<NavPoint>& Nav::points() {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    if (points_loaded_) return points_;
    load_airports();
    points_.clear();
    frequencies_.clear();
    for (auto& [ident, a] : airports_)
        if (a->datum_lat && a->datum_lon) points_.push_back({ident, 1, *a->datum_lat, *a->datum_lon, a->name});
    fs::path base = directory();
    each_line(base / "earth_fix.dat", [&](const std::string& line) {
        auto v = split_ws(line);
        if (v.size() >= 6 && v[1] != "Version" && std::string("-0123456789").find(v[0][0]) != std::string::npos) {
            try {
                points_.push_back({v[2], 11, to_float(v[0]), to_float(v[1]), v[4] + " " + v[3]});
            } catch (const BadRequest&) {
            }
        }
    });
    each_line(base / "earth_nav.dat", [&](const std::string& line) {
        auto v = split_ws(line);
        if (v.size() >= 10 && (v[0] == "2" || v[0] == "3")) {
            try {
                int kind = int(to_int(v[0]));
                double lat = to_float(v[1]), lon = to_float(v[2]);
                points_.push_back({v[7], kind, lat, lon, join(v, " ", 10) + " " + v[9]});
                frequencies_[{v[7], kind, lat, lon}] = to_int(v[4]) * (kind == 3 ? 10 : 1);
            } catch (const BadRequest&) {
            }
        }
    });
    points_loaded_ = true;
    return points_;
}

json Nav::airport_summary(const std::string& ident) {
    auto it = summaries_.find(ident);
    if (it != summaries_.end()) return it->second;
    auto info = airport(ident);
    std::set<std::string> kinds;
    fs::path file = directory() / "CIFP" / (ident + ".dat");
    std::error_code ec;
    if (std::regex_match(ident, airport_code_re()) && fs::exists(file, ec)) {
        for (auto& line : split_lines(read_file(file))) {
            if (!starts_with(line, "APPCH:")) continue;
            auto f = split(line, ',');
            if (f.size() < 3) continue;
            std::string id = strip(f[2]);
            if (id.empty()) continue;
            char c = id[0];
            if (std::string("IG").find(c) != std::string::npos) kinds.insert("ILS");
            else if (std::string("LBUX").find(c) != std::string::npos) kinds.insert("LOC");
            else if (std::string("RPJH").find(c) != std::string::npos) kinds.insert("RNAV");
            else if (std::string("DSVT").find(c) != std::string::npos) kinds.insert("VOR");
            else if (std::string("NQ").find(c) != std::string::npos) kinds.insert("NDB");
        }
    }
    long long rwy = 0;
    if (info)
        for (auto& r : info->runways) rwy = std::max(rwy, r["length"].get<long long>());
    std::string appr = "VFR";
    for (const char* k : {"ILS", "LOC", "RNAV", "VOR", "NDB"})
        if (kinds.count(k)) {
            appr = k;
            break;
        }
    json out{{"rwy", rwy}, {"appr", appr}};
    if (summaries_.size() > 4096) summaries_.clear();
    summaries_[ident] = out;
    return out;
}

json Nav::lookup(const std::string& raw, int kind, double lat, double lon, bool nearest, bool info) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    if (!(-90 <= lat && lat <= 90 && -180 <= lon && lon <= 180) || !(kind == 0 || kind == 1 || kind == 2 || kind == 3 || kind == 11))
        throw BadRequest("Invalid search");
    std::string query = upper(strip(raw));
    if (!nearest && query.empty()) return json::array();
    struct Hit {
        int rank;
        double nm;
        const NavPoint* p;
    };
    std::vector<Hit> hits;
    for (auto& p : points()) {
        if (kind && p.kind != kind) continue;
        if (nearest) {
            if (std::fabs(p.lat - lat) > 3.4) continue;
        } else if (!starts_with(p.ident, query) &&
                   !((p.kind == 1 || p.kind == 2 || p.kind == 3) && upper(p.name).find(query) != std::string::npos)) {
            continue;
        }
        double nm = nm_distance(lat, lon, p.lat, p.lon);
        if (nearest && nm > 200) continue;
        hits.push_back({(nearest || p.ident == query) ? 0 : 1, nm, &p});
    }
    auto less = [](const Hit& a, const Hit& b) {
        return std::make_tuple(a.rank, a.nm, std::cref(a.p->ident), a.p->kind, a.p->lat, a.p->lon, std::cref(a.p->name)) <
               std::make_tuple(b.rank, b.nm, std::cref(b.p->ident), b.p->kind, b.p->lat, b.p->lon, std::cref(b.p->name));
    };
    size_t n = std::min<size_t>(40, hits.size());
    std::partial_sort(hits.begin(), hits.begin() + n, hits.end(), less);
    json out = json::array();
    for (size_t i = 0; i < n; ++i) {
        auto& h = hits[i];
        json row{{"id", h.p->ident}, {"kind", h.p->kind}, {"lat", h.p->lat}, {"lon", h.p->lon}, {"name", h.p->name}, {"nm", py_round(h.nm, 1)}};
        auto f = frequencies_.find({h.p->ident, h.p->kind, h.p->lat, h.p->lon});
        if (f != frequencies_.end()) row["freq"] = f->second;
        if (info && h.p->kind == 1) {
            json summary = airport_summary(h.p->ident);
            for (auto& kv : summary.items()) row[kv.key()] = kv.value();
        }
        out.push_back(row);
    }
    return out;
}

json Nav::terminal(const std::string& airport, const std::string& family) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    std::string cache_key = airport + "\t" + family;
    auto cached = terminals_.find(cache_key);
    if (cached != terminals_.end()) return cached->second;
    if (!this->airport(airport) || !std::regex_match(airport, airport_code_re()) || (family != "SID" && family != "STAR"))
        throw BadRequest("Invalid procedure selection");
    fs::path file = directory() / "CIFP" / (airport + ".dat");
    std::error_code ec;
    std::vector<std::string> text;
    if (fs::exists(file, ec)) text = split_lines(read_file(file));
    json coordinates = read_runways(text);
    std::vector<std::string> runways;
    for (auto& kv : coordinates.items()) runways.push_back(kv.key());
    std::sort(runways.begin(), runways.end());

    std::deque<json> store;
    using Parts = std::vector<std::pair<std::string, std::vector<json*>>>;
    std::vector<std::pair<std::string, Parts>> groups;
    for (auto& line : text) {
        if (!starts_with(line, family + ":")) continue;
        auto raw = split(line, ',');
        std::vector<std::string> v;
        for (auto& s : raw) v.push_back(strip(s));
        if (v.size() < 12) continue;
        json leg = parse_leg(raw);
        leg["id"] = v[4];
        leg["type"] = v[11];
        store.push_back(leg);
        auto g = std::find_if(groups.begin(), groups.end(), [&](auto& p) { return p.first == v[2]; });
        if (g == groups.end()) {
            groups.emplace_back(v[2], Parts{});
            g = groups.end() - 1;
        }
        auto p = std::find_if(g->second.begin(), g->second.end(), [&](auto& q) { return q.first == v[3]; });
        if (p == g->second.end()) {
            g->second.emplace_back(v[3], std::vector<json*>{});
            p = g->second.end() - 1;
        }
        p->second.push_back(&store.back());
    }
    json result = json::object();
    for (auto& [name, parts] : groups) {
        auto get = [&](const std::string& k) -> const std::vector<json*>* {
            for (auto& q : parts)
                if (q.first == k) return &q.second;
            return nullptr;
        };
        std::vector<json*> common;
        if (auto* a = get("")) common.insert(common.end(), a->begin(), a->end());
        if (auto* a = get("ALL")) common.insert(common.end(), a->begin(), a->end());
        bool anyRw = std::any_of(parts.begin(), parts.end(), [](auto& q) { return starts_with(q.first, "RW"); });
        std::vector<std::pair<std::string, std::vector<json*>>> choices;
        for (auto& rw : runways) {
            const std::vector<json*>* rwlegs = get(rw);
            if ((!rwlegs || rwlegs->empty()) && !rw.empty() && (rw.back() == 'L' || rw.back() == 'R'))
                rwlegs = get(rw.substr(0, rw.size() - 1) + "B");
            bool empty = !rwlegs || rwlegs->empty();
            if (empty && anyRw && !(get("ALL") && !get("ALL")->empty())) continue;
            choices.emplace_back(rw, empty ? std::vector<json*>{} : *rwlegs);
        }
        std::vector<std::pair<std::string, std::vector<json*>>> transitions;
        for (auto& q : parts)
            if (!q.first.empty() && q.first != "ALL" && !starts_with(q.first, "RW")) transitions.push_back(q);
        std::vector<json*> used = common;
        for (auto& c : choices) used.insert(used.end(), c.second.begin(), c.second.end());
        for (auto& t : transitions) used.insert(used.end(), t.second.begin(), t.second.end());
        json coords = resolve(airport, used, coordinates);
        auto arr = [](const std::vector<json*>& v) {
            json a = json::array();
            for (auto* l : v) a.push_back(*l);
            return a;
        };
        json jr = json::object(), jt = json::object();
        for (auto& c : choices) jr[c.first] = arr(c.second);
        for (auto& t : transitions) jt[t.first] = arr(t.second);
        result[name] = json{{"runways", jr}, {"common", arr(common)}, {"transitions", jt}, {"coords", coords}};
    }
    if (terminals_.size() > 64) terminals_.clear();
    terminals_[cache_key] = result;
    return result;
}

// --- flight plan text

namespace {
struct Unpacked {
    std::vector<std::string> head;
    std::vector<std::vector<std::string>> rows;
};

Unpacked unpack(const std::string& raw) {
    size_t pos = raw.find("\nNUMENR ");
    if (pos == std::string::npos || pos + 8 >= raw.size()) throw BadRequest("Unknown GPS flight plan format");
    std::string head = raw.substr(0, pos), tail = raw.substr(pos + 8);
    auto lines = split_lines(strip(tail));
    if (lines.empty()) throw BadRequest("Unknown GPS flight plan format");
    long long count = to_int(lines[0]);
    Unpacked u;
    for (size_t i = 1; i < lines.size(); ++i) u.rows.push_back(split_ws(lines[i]));
    if (count != (long long)u.rows.size()) throw BadRequest("Incomplete GPS flight plan");
    for (auto& r : u.rows)
        if (r.size() != 6) throw BadRequest("Incomplete GPS flight plan");
    // The G1000 promotes the first intermediate airport to ADEP after a PPOS start.
    // Its position in the enroute list still identifies it as an editable waypoint.
    auto& rows = u.rows;
    if (!rows.empty() && rows[0][1] == "PPOS" && head.find("\nSID ") == std::string::npos &&
        std::any_of(rows.begin() + 1, rows.end(), [](auto& r) { return r[2] == "ADEP"; })) {
        static const std::regex adep("(^|\n)ADEP [^\n]+");
        head = std::regex_replace(head, adep, "$1DEP PPOS");
        for (size_t i = 1; i < rows.size(); ++i)
            if (rows[i][2] == "ADEP") rows[i][2] = "DRCT";
    }
    u.head = split_lines(head);
    return u;
}

FieldMap head_fields(const std::vector<std::string>& head) {
    FieldMap fields;
    for (size_t i = 2; i < head.size(); ++i) {
        std::string l = strip(head[i]);
        auto sp = l.find(' ');
        if (sp == std::string::npos) continue;
        fields.set(l.substr(0, sp), l.substr(sp + 1));
    }
    return fields;
}

std::pair<double, double> along_track(const std::vector<std::vector<std::string>>& rows, long long i, double nm) {
    if (!std::isfinite(nm) || nm == 0) throw BadRequest("Enter a signed distance");
    long long j = i + (nm > 0 ? 1 : -1);
    if (!(0 <= j && j < (long long)rows.size())) throw BadRequest("No adjacent leg in that direction");
    double a0 = to_float(rows[i][4]), a1 = to_float(rows[i][5]), b0 = to_float(rows[j][4]), b1 = to_float(rows[j][5]);
    double d = nm_distance(a0, a1, b0, b1);
    if (std::fabs(nm) >= d || d < .01) throw BadRequest("Distance must lie inside the adjacent leg");
    double angle = d / 3440.065, t = std::fabs(nm) / d;
    double w[2] = {std::sin((1 - t) * angle) / std::sin(angle), std::sin(t * angle) / std::sin(angle)};
    double pts[2][2] = {{a0, a1}, {b0, b1}};
    double x = 0, y = 0, z = 0;
    for (int k = 0; k < 2; ++k) {
        double la = rad(pts[k][0]), lo = rad(pts[k][1]);
        x += w[k] * std::cos(la) * std::cos(lo);
        y += w[k] * std::cos(la) * std::sin(lo);
        z += w[k] * std::sin(la);
    }
    return {deg(std::atan2(z, std::hypot(x, y))), deg(std::atan2(y, x))};
}

// One racetrack lap of 8 points ending at the fix; inbound is the true course. Radius kt/165 NM matches how X-Plane flies the turn.
std::vector<std::pair<double, double>> hold_lap(double lat, double lon, double inbound, const std::string& turn, double minutes, double kt) {
    double r = kt / 165, length = minutes * kt / 60, s = turn == "R" ? 1 : -1;
    auto right = [](double h) { return std::make_pair(std::cos(rad(h)), -std::sin(rad(h))); };
    auto ahead = [](double h) { return std::make_pair(std::sin(rad(h)), std::cos(rad(h))); };
    std::vector<std::pair<double, double>> pts;
    std::pair<double, double> pos{0., 0.};
    double h = inbound;
    auto arc = [&]() {
        auto rr = right(h);
        double cx = pos.first + r * s * rr.first, cy = pos.second + r * s * rr.second;
        for (double d : {60., 120., 180.}) {
            auto q = right(h + s * d);
            pts.emplace_back(cx - r * s * q.first, cy - r * s * q.second);
        }
        pos = pts.back();
        h = h + s * 180;
    };
    arc();
    auto a = ahead(h);
    pos = {pos.first + length * a.first, pos.second + length * a.second};
    pts.push_back(pos);
    arc();
    pts.emplace_back(0., 0.);
    double k = std::cos(rad(lat));
    std::vector<std::pair<double, double>> out;
    for (auto& [x, y] : pts) out.emplace_back(lat + y / 60, lon + x / (60 * k));
    return out;
}

bool is_hold_name(const std::string& s) {
    return s.size() == 4 && s[0] == 'H' && isdigit((unsigned char)s[1]) && isdigit((unsigned char)s[2]) && s[3] >= 'A' && s[3] <= 'Z';
}
}  // namespace

RouteState route_state(const std::string& snapshot) {
    const std::string sep = "\n--GPS--\n";
    size_t pos = snapshot.find(sep);
    if (pos == std::string::npos) throw BadRequest("Unknown GPS flight plan format");
    std::string raw = snapshot.substr(0, pos), native = snapshot.substr(pos + sep.size());
    auto u = unpack(raw);
    FieldMap fields = head_fields(u.head);
    json legs = json::array();
    for (auto& line : split_lines(native)) {
        auto v = split(line, '\t');
        if (v.size() != 6) throw BadRequest("Invalid GPS rows");
        legs.push_back(json{{"segment", to_int(v[0])}, {"index", to_int(v[1])}, {"id", v[2]}, {"alt", to_int(v[3])},
                            {"lat", to_float(v[4])}, {"lon", to_float(v[5])}});
    }
    json jf = json::object();
    for (auto& kv : fields.items) jf[kv.first] = kv.second;
    json enroute = json::array();
    for (auto& r : u.rows)
        enroute.push_back(json{{"id", r[1]}, {"kind", to_int(r[0])}, {"via", r[2]}, {"lat", to_float(r[4])}, {"lon", to_float(r[5])}});
    json state{{"revision", sha256_hex(raw + "\n" + native).substr(0, 24)}, {"fields", jf}, {"enroute", enroute}, {"legs", legs}};
    return {raw, state};
}

void Nav::load_airways() {
    if (airways_loaded_) return;
    airways_.clear();
    each_line(directory() / "earth_awy.dat", [&](const std::string& line) {
        auto v = split_ws(line);
        if (v.size() != 11 || !(v[6] == "N" || v[6] == "F" || v[6] == "B")) return;
        AwyKey start{v[0], v[1], v[2]}, end{v[3], v[4], v[5]};
        for (auto& name : split(v[10], '-')) {
            auto& graph = airways_[name];
            if (v[6] != "B") graph[start].insert(end);
            if (v[6] != "F") graph[end].insert(start);
        }
    });
    awy_point_order_.clear();
    awy_points_.clear();
    for (auto& p : points()) {
        if (p.kind != 2 && p.kind != 3 && p.kind != 11) continue;
        auto words = split_ws(p.name);
        std::string region = words.empty() ? std::string() : (p.kind == 11 ? words.front() : words.back());
        AwyKey key{p.ident, region, std::to_string(p.kind)};
        auto it = awy_points_.find(key);
        if (it == awy_points_.end()) {
            awy_point_order_.push_back(key);
            awy_points_[key].emplace_back(p.lat, p.lon);
        } else {
            it->second.emplace_back(p.lat, p.lon);
        }
    }
    airways_loaded_ = true;
}

json Nav::airway_paths(const json& row, const std::string& name, std::vector<std::pair<std::string, std::vector<AwyKey>>>* paths) {
    load_airways();
    std::string id = row.at("id").get<std::string>();
    std::string kind = row.at("kind").is_string() ? row["kind"].get<std::string>() : std::to_string(row.at("kind").get<long long>());
    double rlat = json_num(row.at("lat")), rlon = json_num(row.at("lon"));
    std::optional<AwyKey> start;
    for (auto& k : awy_point_order_) {
        if (std::get<0>(k) != id || std::get<2>(k) != kind) continue;
        for (auto& [a, b] : awy_points_[k])
            if (std::fabs(a - rlat) + std::fabs(b - rlon) < .008) {
                start = k;
                break;
            }
        if (start) break;
    }
    if (name.empty()) {
        json names = json::array();
        if (start)
            for (auto& [n, graph] : airways_)
                if (graph.count(*start)) names.push_back(n);
        return names;
    }
    auto git = airways_.find(name);
    if (!start || git == airways_.end() || !git->second.count(*start)) throw BadRequest("Airway unavailable at this waypoint");
    auto& graph = git->second;
    std::map<AwyKey, std::vector<AwyKey>> found{{*start, {}}};
    std::vector<AwyKey> discovered;
    std::deque<AwyKey> queue{*start};
    while (!queue.empty()) {
        AwyKey cur = queue.front();
        queue.pop_front();
        auto nit = graph.find(cur);
        if (nit == graph.end()) continue;
        for (auto& target : nit->second) {  // std::set iterates sorted, like sorted() in Python
            if (found.count(target) || !awy_points_.count(target)) continue;
            auto path = found[cur];
            path.push_back(target);
            found[target] = path;
            discovered.push_back(target);
            queue.push_back(target);
        }
    }
    json keys = json::array();
    for (auto& k : discovered) {
        std::string key = std::get<0>(k) + ":" + std::get<1>(k) + ":" + std::get<2>(k);
        keys.push_back(key);
        if (paths) paths->emplace_back(key, found[k]);
    }
    return keys;
}

json Nav::airway_choices(const json& row, const std::string& name) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    return airway_paths(row, name, nullptr);
}

std::string Nav::make_edit(const std::string& raw_in, const json& msg) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    std::string raw = raw_in;
    std::string op = msg.at("op").get<std::string>();
    if ((op == "SID" || op == "STAR") && msg.contains("airportPoint") && !msg["airportPoint"].is_null() &&
        !(msg["airportPoint"].is_object() && msg["airportPoint"].empty()))
        raw = make_edit(raw, json{{"op", op == "SID" ? "origin" : "destination"}, {"point", msg["airportPoint"]}});
    auto u = unpack(raw);
    auto& head = u.head;
    auto& rows = u.rows;
    FieldMap fields = head_fields(head);
    // A row's airway only means something from the waypoint before it, so remember which waypoint that was.
    auto link = [](const std::vector<std::string>& from, const std::vector<std::string>& to) {
        std::string key;
        for (auto* r : {&from, &to})
            for (size_t n : {1, 4, 5}) key += (*r)[n] + " ";
        return key;
    };
    std::set<std::string> links;
    for (size_t j = 1; j < rows.size(); ++j) links.insert(link(rows[j - 1], rows[j]));

    long long i = 0;
    bool i_is_int = msg.contains("index") && json_is_int(msg["index"]);
    if (i_is_int) i = msg["index"].get<long long>();
    if (op == "move" || op == "remove" || op == "insert") {
        long long limit = (long long)rows.size() + (op == "insert" ? 1 : 0);
        if (!i_is_int || !(0 <= i && i < limit)) throw BadRequest("Waypoint changed");
    }
    json point = msg.contains("point") ? msg["point"] : json::object();
    long long k = 0;
    std::string ident;
    double a = 0, b = 0;
    std::vector<std::string> row;
    if (op == "origin" || op == "destination" || op == "insert" || op == "direct" || op == "hold") {
        const json& jk = point.at("kind");
        if (!jk.is_number()) throw BadRequest("Invalid waypoint");
        double kd = jk.get<double>();
        if (kd != 1 && kd != 2 && kd != 3 && kd != 11 && kd != 28) throw BadRequest("Invalid waypoint");
        k = (long long)kd;
        if (!point.at("id").is_string()) throw Unavailable("Invalid waypoint id");
        ident = point["id"].get<std::string>();
        a = json_num(point.at("lat"));
        b = json_num(point.at("lon"));
        static const std::regex ident_re("[A-Z0-9]{1,10}");
        if (!std::regex_match(ident, ident_re) || !(-90 <= a && a <= 90 && -180 <= b && b <= 180)) throw BadRequest("Invalid waypoint");
        if (k != 28) {
            bool known = false;
            for (auto& p : points())
                if (p.ident == ident && p.kind == k && std::fabs(p.lat - a) < .00001 && std::fabs(p.lon - b) < .00001) {
                    known = true;
                    break;
                }
            if (!known) throw BadRequest("Waypoint absent from database");
        }
        row = {std::to_string(k), ident, "DRCT", "0", format_fixed7(a), format_fixed7(b)};
    }
    auto find_row = [&]() -> long long {
        for (size_t j = 0; j < rows.size(); ++j)
            if (rows[j][1] == ident && std::fabs(to_float(rows[j][4]) - a) < .001 && std::fabs(to_float(rows[j][5]) - b) < .001) return (long long)j;
        return -1;
    };
    if (op == "origin" || op == "destination") {
        if (k != 1) throw BadRequest("Select an airport");
        bool origin = op == "origin";
        std::string key = origin ? "ADEP" : "ADES", other = origin ? "DEP" : "DES";
        std::vector<std::string> dependent = origin ? std::vector<std::string>{"DEPRWY", "SID", "SIDTRANS"}
                                                    : std::vector<std::string>{"DESRWY", "STAR", "STARTRANS", "APP", "APPTRANS"};
        if (fields.value(key, "\x01") != ident)
            for (auto& n : dependent) fields.pop(n);
        auto end_index = [&]() { return origin ? size_t(0) : rows.size() - 1; };
        if (!rows.empty()) {
            auto& r = rows[end_index()];
            if (r[2] != (origin ? "ADES" : "ADEP") && (fields.has(key) || fields.has(other)) &&
                ((fields.has(key) && r[1] == *fields.get(key)) || (fields.has(other) && r[1] == *fields.get(other))))
                rows.erase(rows.begin() + (long)end_index());
        }
        // Promote the adjacent Direct-To airport instead of adding it a second time.
        if (!rows.empty() && rows[end_index()][1] == ident && rows[end_index()][2] == "DRCT") rows.erase(rows.begin() + (long)end_index());
        fields.pop(other);
        fields.set(key, ident);
        row[2] = key;
        rows.insert(origin ? rows.begin() : rows.end(), row);
    } else if (op == "direct" || op == "insert") {
        if (op == "direct") {
            i = find_row();
            if (i < 0) {
                i = (long long)rows.size() - ((!rows.empty() && rows.back()[2] == "ADES") ? 1 : 0);
                rows.insert(rows.begin() + i, row);
            }
        } else {
            if ((i == 0 && !rows.empty() && rows[0][2] == "ADEP") || (i == (long long)rows.size() && !rows.empty() && rows.back()[2] == "ADES"))
                throw BadRequest("Insert between origin and destination");
            rows.insert(rows.begin() + i, row);
        }
    } else if (op == "hold") {
        const json& course = msg.at("course");
        json turn = msg.contains("turn") ? msg["turn"] : json();
        json minutes = msg.contains("minutes") ? msg["minutes"] : json(1);
        json kt = msg.contains("kt") ? msg["kt"] : json(100);
        json var = msg.contains("magVar") ? msg["magVar"] : json(0);
        auto num = [](const json& v) { return v.is_number() && std::isfinite(v.get<double>()); };
        if (!json_is_int(course) || !(0 <= course.get<long long>() && course.get<long long>() <= 359)) throw BadRequest("Course must be 0 to 359");
        if (!(turn == "R" || turn == "L")) throw BadRequest("Turn must be R or L");
        if (!num(minutes) || !(.5 <= minutes.get<double>() && minutes.get<double>() <= 10)) throw BadRequest("Leg time must be 0.5 to 10 minutes");
        if (!num(kt) || !(60 <= kt.get<double>() && kt.get<double>() <= 300)) throw BadRequest("Speed must be 60 to 300 knots");
        if (!num(var) || std::fabs(var.get<double>()) > 40) throw BadRequest("Magnetic variation must be within 40 degrees");
        if (is_hold_name(ident)) throw BadRequest("Invalid waypoint");
        rows.erase(std::remove_if(rows.begin(), rows.end(), [](auto& r) { return is_hold_name(r[1]); }), rows.end());
        i = find_row();
        if (i < 0) {
            i = (long long)rows.size() - ((!rows.empty() && rows.back()[2] == "ADES") ? 1 : 0);
            rows.insert(rows.begin() + i, row);
        }
        if (rows[i][2] == "ADES") throw BadRequest("Select an enroute waypoint");
        int laps = 6;
        while (laps > 1 && (long long)rows.size() + 8 * laps > 100) --laps;
        auto lap = hold_lap(a, b, double(course.get<long long>()) - var.get<double>(), turn.get<std::string>(), minutes.get<double>(), kt.get<double>());
        std::vector<std::vector<std::string>> added;
        for (int n = 1; n <= laps; ++n)
            for (size_t j = 0; j < lap.size(); ++j)
                added.push_back({"28", fmt("H%02d%c", n, "ABCDEFGH"[j]), "DRCT", "0", format_fixed7(lap[j].first), format_fixed7(lap[j].second)});
        rows.insert(rows.begin() + i + 1, added.begin(), added.end());
    } else if (op == "remove-hold") {
        rows.erase(std::remove_if(rows.begin(), rows.end(), [](auto& r) { return is_hold_name(r[1]); }), rows.end());
    } else if (op == "airway" || op == "along") {
        if (!i_is_int || !(0 <= i && i < (long long)rows.size())) throw BadRequest("Unknown route waypoint");
        if (op == "along") {
            double nm = json_num(msg.at("nm"));
            auto [la, lo] = along_track(rows, i, nm);
            long long insert = i + (nm > 0 ? 1 : 0);
            std::string label;
            for (int n = 1; n < 1000 && label.empty(); ++n) {
                std::string candidate = fmt("AT%03d", n);
                if (std::none_of(rows.begin(), rows.end(), [&](auto& r) { return r[1] == candidate; })) label = candidate;
            }
            if (label.empty()) throw BadRequest("Along-track waypoint limit reached");
            rows.insert(rows.begin() + insert, {"28", label, "DRCT", "0", format_fixed7(la), format_fixed7(lo)});
        } else {
            if (rows[i][2] == "ADES") throw BadRequest("Select an enroute entry point");
            json entry{{"id", rows[i][1]}, {"kind", to_int(rows[i][0])}, {"lat", to_float(rows[i][4])}, {"lon", to_float(rows[i][5])}};
            std::string airway = msg.at("airway").get<std::string>();
            std::vector<std::pair<std::string, std::vector<AwyKey>>> paths;
            airway_paths(entry, airway, &paths);
            std::string exit = msg.at("exit").is_string() ? msg["exit"].get<std::string>() : std::string("\x01");
            auto p = std::find_if(paths.begin(), paths.end(), [&](auto& q) { return q.first == exit; });
            if (p == paths.end() || p->second.empty()) throw BadRequest("Invalid airway exit");
            std::vector<std::vector<std::string>> added;
            for (auto& key : p->second) {
                auto& coords = awy_points_[key];
                std::set<std::pair<double, double>> unique(coords.begin(), coords.end());
                if (unique.size() != 1) throw BadRequest("Ambiguous airway waypoint");
                added.push_back({std::get<2>(key), std::get<0>(key), airway, "0", format_fixed7(coords[0].first), format_fixed7(coords[0].second)});
            }
            // Waypoints that already follow in the plan and are part of the airway are not repeated.
            auto on_airway = [&](const std::vector<std::string>& r) {
                return std::any_of(added.begin(), added.end(), [&](auto& q) {
                    return q[1] == r[1] && std::fabs(to_float(q[4]) - to_float(r[4])) < .001 && std::fabs(to_float(q[5]) - to_float(r[5])) < .001;
                });
            };
            while (i + 1 < (long long)rows.size() && on_airway(rows[i + 1])) rows.erase(rows.begin() + i + 1);
            for (size_t j = 0; j < added.size(); ++j) links.insert(link(j ? added[j - 1] : rows[i], added[j]));
            rows.insert(rows.begin() + i + 1, added.begin(), added.end());
        }
    } else if (op == "move" || op == "remove") {
        const std::string* dep = fields.get("DEP");
        if (rows[i][2] == "ADEP" || rows[i][2] == "ADES" || (i == 0 && dep && *dep == rows[i][1]))
            throw BadRequest("Use the airport selector to change this endpoint");
        if (op == "move") {
            json step = msg.contains("step") ? msg["step"] : json();
            long long s = 0;
            if (step.is_number() && (step.get<double>() == -1 || step.get<double>() == 1)) s = (long long)step.get<double>();
            if (s == 0 || !(0 <= i + s && i + s < (long long)rows.size()) || rows[i + s][2] == "ADEP" || rows[i + s][2] == "ADES" ||
                (i + s == 0 && dep && *dep == rows[0][1]))
                throw BadRequest("Waypoint cannot move past the endpoint");
            std::swap(rows[i], rows[i + s]);
            rows[i][2] = "DRCT";
            rows[i + s][2] = "DRCT";
        } else {
            rows.erase(rows.begin() + i);
        }
    } else if (op == "SID" || op == "STAR") {
        bool dep = op == "SID";
        std::string airport = fields.value(dep ? "ADEP" : "ADES");
        std::string name = msg.at("procedure").get<std::string>(), rw = msg.at("runway").get<std::string>();
        json jtr = msg.at("transition");
        std::string tr = jtr.is_string() ? jtr.get<std::string>() : std::string();
        json procs = terminal(airport, op);
        if (!procs.contains(name) || !procs[name]["runways"].contains(rw) || (!tr.empty() && !procs[name]["transitions"].contains(tr)))
            throw BadRequest("Invalid terminal procedure");
        if (!dep && fields.has("APP") && !fields.value("APP").empty() && fields.value("DESRWY", "\x01") != rw)
            throw BadRequest("Arrival runway differs from loaded approach");
        fields.set(dep ? "DEPRWY" : "DESRWY", rw);
        fields.set(op, name);
        fields.pop(op + "TRANS");
        if (!tr.empty()) fields.set(op + "TRANS", tr);
    } else if (op == "remove-SID" || op == "remove-STAR") {
        std::string key = op.substr(7);
        fields.pop(key);
        fields.pop(key + "TRANS");
        if (key == "SID" || fields.value("APP").empty()) fields.pop(key == "SID" ? "DEPRWY" : "DESRWY");
    } else {
        throw BadRequest("Unknown route edit");
    }
    for (size_t j = 0; j < rows.size(); ++j)
        if (rows[j][2] != "ADEP" && rows[j][2] != "ADES" && (j == 0 || !links.count(link(rows[j - 1], rows[j])))) rows[j][2] = "DRCT";
    // A non-airport endpoint also needs a DEP or DES record in an FMS file.
    for (int e = 0; e < 2; ++e) {
        std::string apt = e == 0 ? "ADEP" : "ADES", key = e == 0 ? "DEP" : "DES";
        if (!rows.empty() && !fields.has(apt))
            fields.set(key, e == 0 ? rows.front()[1] : rows.back()[1]);
        else if (rows.empty())
            fields.pop(key);
    }
    if (rows.size() > 100) throw BadRequest("GPS route capacity exceeded");
    std::vector<std::string> keys = {"CYCLE", "ADEP", "DEP", "DEPRWY", "SID", "SIDTRANS", "ADES", "DES", "DESRWY", "STAR", "STARTRANS", "APP", "APPTRANS"};
    for (auto& kv : fields.items)
        if (std::find(keys.begin(), keys.end(), kv.first) == keys.end()) keys.push_back(kv.first);
    std::vector<std::string> out(head.begin(), head.begin() + std::min<size_t>(2, head.size()));
    for (auto& key : keys)
        if (fields.has(key)) out.push_back(key + " " + *fields.get(key));
    out.push_back("NUMENR " + std::to_string(rows.size()));
    for (auto& r : rows) out.push_back(join(r, " "));
    return join(out, "\n") + "\n";
}

// ------------------------------------------------------------------------------------------- map tiles

json Nav::tile(bool fixes, int lat, int lon) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    auto& tiles = fixes ? navigation_tiles() : airport_tiles();
    auto it = tiles.find({lat, lon});
    return it == tiles.end() ? json::array() : it->second;
}

const std::map<std::pair<int, int>, json>& Nav::airport_tiles() {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    if (apt_tiles_loaded_) return apt_tiles_;
    load_airports();
    apt_tiles_.clear();
    std::set<const Airport*> seen;
    for (auto& [code, a] : airports_) {
        if (seen.count(a.get()) || !a->datum_lat || !a->datum_lon) continue;
        seen.insert(a.get());
        double lat = *a->datum_lat, lon = *a->datum_lon;
        json ends = json::array();
        for (auto& e : a->runwayEnds) ends.push_back(json::array({e[0], e[1], e[2], e[3]}));
        auto& tile = apt_tiles_[{int(std::floor(lat)), int(std::floor(lon))}];
        if (tile.is_null()) tile = json::array();
        tile.push_back(json::array({code, lat, lon, ends}));
    }
    apt_tiles_loaded_ = true;
    return apt_tiles_;
}

const std::map<std::pair<int, int>, json>& Nav::navigation_tiles() {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    if (nav_tiles_loaded_) return nav_tiles_;
    nav_tiles_.clear();
    for (auto& p : points()) {
        if (p.kind == 1) continue;
        auto& tile = nav_tiles_[{int(std::floor(p.lat)), int(std::floor(p.lon))}];
        if (tile.is_null()) tile = json::array();
        tile.push_back(json::array({p.ident, p.lat, p.lon, p.kind}));
    }
    nav_tiles_loaded_ = true;
    return nav_tiles_;
}

}  // namespace gtn
