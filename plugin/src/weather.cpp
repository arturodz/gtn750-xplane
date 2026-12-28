// Weather for the GTN 750 Weather page, from X-Plane 12's weather API (XPLMWeather).
#include "weather.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <mutex>
#include <regex>

#include "XPLMWeather.h"
#include "navdata.h"
#include "sim.h"

namespace gtn {
namespace weather {
namespace {

constexpr double kRad = 3.14159265358979323846 / 180;
constexpr int kPerFrame = 40;  // weather reads per flight loop, so sampling never stalls a frame

double seconds() {
    return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

// One read of X-Plane's weather at a point. Main thread only.
bool read_at(double lat, double lon, double alt_m, XPLMWeatherInfo_t& w) {
    w = XPLMWeatherInfo_t{};
    w.structSize = sizeof w;
    return XPLMGetWeatherAtLocation(lat, lon, alt_m, &w) != 0;
}

struct Cell {
    int precip = 0;  // 0-100: X-Plane's precipitation ratio, the larger of the surface and 3,000 ft values
    bool snow = false;
    int cover = 0;  // 0-100: the largest cloud coverage
    int tops = 0;   // hundreds of feet MSL: the highest top of a layer covering at least a quarter of the sky
    bool convective = false;
};

Cell cell_from(const XPLMWeatherInfo_t& w) {
    Cell c;
    double p = std::max(std::isfinite(w.precip_rate) ? w.precip_rate : 0.f, std::isfinite(w.precip_rate_alt) ? w.precip_rate_alt : 0.f);
    c.precip = int(std::lround(std::clamp(p, 0.0, 1.0) * 100));
    // temperature_alt is at the 3,000 ft sample altitude: about 6 °C warmer at the surface.
    c.snow = c.precip > 0 && std::isfinite(w.temperature_alt) && w.temperature_alt + 6 <= 1;
    double cover = 0, tops = 0;
    for (const auto& layer : w.cloud_layers) {
        if (!(layer.coverage > 0.02) || !std::isfinite(layer.alt_top)) continue;
        cover = std::max(cover, double(layer.coverage));
        if (layer.coverage >= .25) tops = std::max(tops, double(layer.alt_top));
        if (layer.cloud_type >= 2.5 && layer.coverage >= .3) c.convective = true;
    }
    c.cover = int(std::lround(std::clamp(cover, 0.0, 1.0) * 100));
    c.tops = int(std::lround(tops / 0.3048 / 100));
    return c;
}

std::string two(int v) { return fmt("%02d", v); }
std::string temp(double c) {
    int v = int(std::lround(c));
    return (v < 0 ? "M" : "") + two(std::abs(v));
}

// A METAR in the usual layout, from X-Plane's weather at the airport, for when X-Plane has no downloaded
// report: manual weather, or an airport without a station. US, Canadian and Pacific airports report in
// statute miles and inches of mercury, the rest of the world in metres and hectopascals.
std::string simulated_metar(const std::string& ident, double elev_ft, const XPLMWeatherInfo_t& w, int day, double zulu_sec) {
    bool us = !ident.empty() && (ident[0] == 'K' || ident[0] == 'C' || ident[0] == 'P');
    int minutes = int(zulu_sec / 60) % (24 * 60);
    std::string out = ident + " " + two(day) + two(minutes / 60) + two(minutes % 60) + "Z ";
    // Wind from the airport-altitude sample, gusts from the lowest wind layer.
    double kt = std::isfinite(w.wind_spd_alt) ? w.wind_spd_alt * 1.943844 : 0;
    int dir = int(std::lround((std::isfinite(w.wind_dir_alt) ? w.wind_dir_alt : 0) / 10) * 10) % 360;
    if (dir <= 0) dir = 360;
    if (kt < 1)
        out += "00000KT ";
    else {
        out += fmt("%03d%02d", dir, int(std::lround(kt)));
        double gust = w.wind_layers[0].gust_speed * 1.943844;
        if (std::isfinite(gust) && gust >= kt + 8) out += fmt("G%02d", int(std::lround(gust)));
        out += "KT ";
    }
    double vis_m = std::isfinite(w.visibility) ? std::max(0.f, w.visibility) : 10000;
    if (us) {
        double sm = vis_m / 1609.344;
        if (sm >= 10)
            out += "10SM ";
        else if (sm >= 3)
            out += fmt("%dSM ", int(sm));
        else if (sm >= 1)
            out += fmt("%d%sSM ", int(sm), sm - int(sm) >= .5 ? " 1/2" : "");
        else
            out += sm >= .5 ? "1/2SM " : sm >= .25 ? "1/4SM " : "M1/4SM ";
    } else {
        int m = vis_m >= 9999 ? 9999 : vis_m >= 5000 ? int(vis_m / 1000) * 1000 : vis_m >= 800 ? int(vis_m / 100) * 100 : int(vis_m / 50) * 50;
        out += fmt("%04d ", m);
    }
    Cell c = cell_from(w);
    if (c.precip >= 5) {
        std::string what = c.snow ? "SN" : "RA";
        if (c.convective && c.precip >= 40) what = "TS" + what;
        out += (c.precip < 25 ? "-" : c.precip >= 60 ? "+" : "") + what + " ";
    }
    // Layers lowest first, heights above the airport.
    std::vector<std::pair<double, std::string>> layers;
    for (const auto& layer : w.cloud_layers) {
        if (!(layer.coverage >= .05) || !std::isfinite(layer.alt_base)) continue;
        double agl = std::max(0.0, layer.alt_base / 0.3048 - elev_ft);
        int hundreds = agl < 5000 ? int(std::lround(agl / 100)) : int(std::lround(agl / 500)) * 5;
        std::string amount = layer.coverage <= .25 ? "FEW" : layer.coverage <= .5 ? "SCT" : layer.coverage < .95 ? "BKN" : "OVC";
        layers.push_back({agl, amount + fmt("%03d", std::min(hundreds, 999)) + (layer.cloud_type >= 2.5 ? "CB" : "")});
    }
    std::sort(layers.begin(), layers.end());
    if (layers.empty())
        out += us ? "CLR " : "NSC ";
    else
        for (auto& l : layers) out += l.second + " ";
    if (std::isfinite(w.temperature_alt) && std::isfinite(w.dewpoint_alt))
        out += temp(w.temperature_alt) + "/" + temp(std::min(w.dewpoint_alt, w.temperature_alt)) + " ";
    if (std::isfinite(w.pressure_sl) && w.pressure_sl > 80000) {
        if (us)
            out += fmt("A%04d", int(std::lround(w.pressure_sl / 3386.389 * 100)));
        else
            out += fmt("Q%04d", int(std::lround(w.pressure_sl / 100)));
    }
    while (!out.empty() && out.back() == ' ') out.pop_back();
    return out;
}

struct Candidate {
    std::string ident, name;
    double lat, lon, elev_ft, nm;
};

std::mutex mutex;
json cached;
double cached_at = -1e9, cached_lat = 0, cached_lon = 0;

json sample(Nav& nav) {
    // Where the aircraft is, and the time for the simulated reports.
    struct Here {
        double lat, lon, zulu;
        int day;
    };
    Here here = main_thread().call([] {
        auto num = [](const std::string& n, double fallback) {
            try {
                return xp::has(n) ? xp::number(n) : fallback;
            } catch (const std::exception&) {
                return fallback;
            }
        };
        int day = int(num("sim/cockpit2/clock_timer/current_day", 0));
        if (day < 1 || day > 31) {  // day of the year, counted from 0, without leap days
            int d = int(num("sim/time/local_date_days", 0)) % 365;
            static const int months[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
            int m = 0;
            while (m < 11 && d >= months[m]) d -= months[m++];
            day = d + 1;
        }
        return Here{num("sim/flightmodel/position/latitude", 0), num("sim/flightmodel/position/longitude", 0),
                    num("sim/time/zulu_time_sec", 0), day};
    });
    const int mid = kGrid / 2;
    const double cos_lat = std::max(.05, std::cos(here.lat * kRad));
    auto lat_of = [=](int row) { return here.lat + (row - mid) * kSpacingNm / 60; };
    auto lon_of = [=](int col) {
        double lon = here.lon + (col - mid) * kSpacingNm / (60 * cos_lat);
        return lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon;
    };

    // The grid, a few dozen reads per frame. Rows run south to north, columns west to east.
    std::vector<Cell> cells(size_t(kGrid * kGrid));
    for (int start = 0; start < kGrid * kGrid; start += kPerFrame) {
        int end = std::min(kGrid * kGrid, start + kPerFrame);
        auto part = main_thread().call([start, end, lat_of, lon_of] {
            std::vector<Cell> out;
            XPLMWeatherInfo_t w;
            for (int i = start; i < end; ++i) {
                read_at(lat_of(i / kGrid), lon_of(i % kGrid), 914.4, w);
                out.push_back(cell_from(w));
            }
            return out;
        });
        std::copy(part.begin(), part.end(), cells.begin() + start);
    }

    // Airports with an ICAO-style ident, nearest first. Seaplane bases and heliports have no METAR.
    std::vector<Candidate> nearby;
    for (const auto& [ident, a] : nav.airports()) {
        if (!a || a->aptType != "1" || !a->datum_lat || !a->datum_lon || ident.size() != 4) continue;
        if (!std::all_of(ident.begin(), ident.end(), [](char ch) { return ch >= 'A' && ch <= 'Z'; })) continue;
        double nm = nm_distance(here.lat, here.lon, *a->datum_lat, *a->datum_lon);
        if (nm <= mid * kSpacingNm) nearby.push_back({ident, a->name, *a->datum_lat, *a->datum_lon, double(a->elevation.value_or(0)), nm});
    }
    std::sort(nearby.begin(), nearby.end(), [](const Candidate& a, const Candidate& b) { return a.nm < b.nm; });
    if (nearby.size() > 60) nearby.resize(60);

    // Downloaded METARs where X-Plane has them; a report from the simulated weather otherwise. Airports
    // without a station of their own only make the list while it is short.
    json airports = json::array(), extra = json::array();
    for (size_t start = 0; start < nearby.size(); start += 10) {
        std::vector<Candidate> part(nearby.begin() + long(start), nearby.begin() + long(std::min(nearby.size(), start + 10)));
        auto rows = main_thread().call([part, here] {
            json rows = json::array();
            for (const auto& c : part) {
                XPLMFixedString150_t raw{};
                XPLMGetMETARForAirport(c.ident.c_str(), &raw);
                std::string metar(raw.buffer, strnlen(raw.buffer, sizeof raw.buffer));
                while (!metar.empty() && (metar.back() == ' ' || metar.back() == '\n' || metar.back() == '\r')) metar.pop_back();
                XPLMWeatherInfo_t w;
                bool station = read_at(c.lat, c.lon, c.elev_ft * 0.3048, w);
                bool downloaded = !metar.empty();
                if (!downloaded) metar = simulated_metar(c.ident, c.elev_ft, w, here.day, here.zulu);
                rows.push_back({{"id", c.ident},
                                {"name", c.name},
                                {"lat", py_round(c.lat, 5)},
                                {"lon", py_round(c.lon, 5)},
                                {"distance", py_round(c.nm, 1)},
                                {"metar", metar},
                                {"source", downloaded ? "downloaded" : "simulated"},
                                {"station", station || downloaded},
                                {"category", flight_category(metar)}});
            }
            return rows;
        });
        for (auto& r : rows) (r["station"].get<bool>() ? airports : extra).push_back(r);
    }
    for (auto& r : extra) {
        if (airports.size() >= 8) break;
        airports.push_back(r);
    }
    std::stable_sort(airports.begin(), airports.end(), [](const json& a, const json& b) { return a["distance"].get<double>() < b["distance"].get<double>(); });
    if (airports.size() > 30) airports.erase(airports.begin() + 30, airports.end());

    json precip = json::array(), snow = json::array(), cover = json::array(), tops = json::array(), convective = json::array();
    for (const Cell& c : cells) {
        precip.push_back(c.precip);
        snow.push_back(c.snow ? 1 : 0);
        cover.push_back(c.cover);
        tops.push_back(c.tops);
        convective.push_back(c.convective ? 1 : 0);
    }
    return {{"available", true},
            {"lat", py_round(here.lat, 5)},
            {"lon", py_round(here.lon, 5)},
            {"size", kGrid},
            {"spacing", kSpacingNm},
            {"zulu", py_round(here.zulu)},
            {"precip", precip},
            {"snow", snow},
            {"cover", cover},
            {"tops", tops},
            {"convective", convective},
            {"airports", airports}};
}

}  // namespace

std::string flight_category(const std::string& metar) {
    static const std::regex ceiling_re(R"(\b(?:BKN|OVC|VV)(\d{3})(?:CB|TCU)?\b)");
    static const std::regex sm_re(R"(\b(M)?(?:(\d+) )?(\d+)(?:/(\d+))?SM\b)");
    static const std::regex m_re(R"(\b(\d{4})\b(?!/|Z))");
    std::smatch m;
    double ceiling = -1, vis_sm = -1;
    // Only the report itself: not the remarks, nor the forecast some countries add ("TEMPO 2000 BKN006").
    static const std::regex end_re(R"(\s(?:RMK|TEMPO|BECMG|INTER|NOSIG|PROB\d\d|FM\d{4,6})\b)");
    std::string body = std::regex_search(metar, m, end_re) ? m.prefix().str() : metar;
    // Skip ident and time so a 4-digit time cannot look like a visibility.
    if (std::regex_search(body, m, std::regex(R"(\b\d{6}Z\b)"))) body = m.suffix().str();
    for (auto it = std::sregex_iterator(body.begin(), body.end(), ceiling_re); it != std::sregex_iterator(); ++it) {
        double ft = std::stod((*it)[1].str()) * 100;
        if (ceiling < 0 || ft < ceiling) ceiling = ft;
    }
    if (body.find("CAVOK") != std::string::npos) {
        vis_sm = 10;
    } else if (std::regex_search(body, m, sm_re)) {
        double whole = m[2].matched ? std::stod(m[2].str()) : 0, num = std::stod(m[3].str());
        vis_sm = whole + (m[4].matched ? num / std::stod(m[4].str()) : num);
    } else {
        std::string wind_stripped = std::regex_replace(body, std::regex(R"(\b\S*KT\b)"), "");
        if (std::regex_search(wind_stripped, m, m_re)) vis_sm = std::stod(m[1].str()) / 1609.344;
    }
    if (ceiling < 0 && vis_sm < 0) return "";
    auto worst = [&](double cig, double vis) { return (ceiling >= 0 && ceiling < cig) || (vis_sm >= 0 && vis_sm < vis); };
    if (worst(500, 1)) return "LIFR";
    if (worst(1000, 3)) return "IFR";
    // MVFR includes its upper limits: a ceiling of 3,000 ft or 5 SM exactly.
    if ((ceiling >= 0 && ceiling <= 3000) || (vis_sm >= 0 && vis_sm <= 5)) return "MVFR";
    return "VFR";
}

json report(Nav& nav) {
    std::lock_guard<std::mutex> lock(mutex);
    double now = seconds();
    bool fresh = now - cached_at < kMaxAgeSec;
    if (fresh) {
        auto pos = main_thread().call([] {
            return std::make_pair(xp::number("sim/flightmodel/position/latitude"), xp::number("sim/flightmodel/position/longitude"));
        });
        fresh = nm_distance(cached_lat, cached_lon, pos.first, pos.second) < 15;
    }
    if (!fresh) {
        cached = sample(nav);
        cached_at = seconds();
        cached_lat = cached["lat"].get<double>();
        cached_lon = cached["lon"].get<double>();
    }
    json out = cached;
    out["age"] = py_round(now - cached_at);
    if (out["age"].get<double>() < 0) out["age"] = 0;
    return out;
}

}  // namespace weather
}  // namespace gtn
