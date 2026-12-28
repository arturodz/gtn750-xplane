// Bridge to the aircraft GPS flight plan. Port of GTNTraining.lua (the FlyWithLua script): the same
// XPLM navigation calls, now made directly from the plugin on X-Plane's main thread.
#include <cctype>
#include <regex>

#include "sim.h"

#include "XPLMDataAccess.h"
#include "XPLMNavigation.h"

namespace gtn {
namespace fms {

namespace {
std::mutex state_mutex;
Snapshot state;
fs::path output_folder;

const int PRIMARY = 0, APPROACH = 2;

std::string plan_text() {
    std::string buf(65536, '\0');
    unsigned int n = XPLMSaveFMSFlightPlan(0, &buf[0], 65536);
    if (!(n > 0 && n < 65536)) throw Conflict("GPS flight plan unavailable");
    buf.resize(std::min<size_t>(n, buf.find('\0')));
    return buf;
}

int count(int plan) { return XPLMCountFMSFlightPlanEntries(plan); }
int destination(int plan) { return XPLMGetDestinationFMSFlightPlanEntry(plan); }

std::string waypoint(int plan, int i) {
    if (i < 0 || i >= count(plan)) return "";
    char id[256] = {0};
    XPLMGetFMSFlightPlanEntryInfo(plan, i, nullptr, id, nullptr, nullptr, nullptr, nullptr);
    return id;
}

std::pair<float, float> position(int plan, int i) {
    float lat = 0, lon = 0;
    if (i >= 0 && i < count(plan)) XPLMGetFMSFlightPlanEntryInfo(plan, i, nullptr, nullptr, nullptr, nullptr, &lat, &lon);
    return {lat, lon};
}

// plan:match("\nKEY ([^%s]+)")
std::optional<std::string> field(const std::string& plan, const std::string& key) {
    std::string needle = "\n" + key + " ";
    for (size_t pos = plan.find(needle); pos != std::string::npos; pos = plan.find(needle, pos + 1)) {
        size_t start = pos + needle.size(), end = start;
        while (end < plan.size() && !std::isspace((unsigned char)plan[end])) ++end;
        if (end > start) return plan.substr(start, end - start);
    }
    return std::nullopt;
}

std::string native_rows() {
    std::vector<std::string> lines;
    for (int segment : {PRIMARY, APPROACH}) {
        for (int i = 0; i < count(segment); ++i) {
            char id[256] = {0};
            int alt = 0;
            float lat = 0, lon = 0;
            XPLMGetFMSFlightPlanEntryInfo(segment, i, nullptr, id, nullptr, &alt, &lat, &lon);
            lines.push_back(fmt("%d\t%d\t%s\t%d\t%.7f\t%.7f", segment, i, id, alt, double(lat), double(lon)));
        }
    }
    return join(lines, "\n");
}

std::string active_fix() { return xp::text("sim/cockpit2/radios/indicators/gps_nav_id"); }

void save(const std::string& name, const std::string& content) {
    if (!output_folder.empty()) write_file(output_folder / name, content);
}

// The active Direct-To marker ("id\tlat\tlon", empty when none) is also kept in direct.txt, as the Lua
// bridge did, so a plugin reload does not turn an active Direct-To into a plain leg on the next route edit.
void set_direct(const std::optional<std::string>& marker) {
    {
        std::lock_guard<std::mutex> lock(state_mutex);
        state.direct = marker;
    }
    if (marker) save("direct.txt", *marker);
}

std::string current_direct() {
    std::lock_guard<std::mutex> lock(state_mutex);
    return state.direct.value_or("");
}

std::string first_column(const std::string& s) { return s.substr(0, s.find('\t')); }

void require(bool ok, const char* message) {
    if (!ok) throw Conflict(message);
}

void load(const std::string& text) { XPLMLoadFMSFlightPlan(0, text.c_str(), (unsigned int)text.size()); }

std::optional<int> find_point(int segment, const std::string& id, double a, double b) {
    std::optional<int> best;
    double dist = 0.002;
    for (int i = 0; i < count(segment); ++i) {
        if (waypoint(segment, i) != id) continue;
        auto [lat, lon] = position(segment, i);
        double d = std::fabs(a - lat) + std::fabs(b - lon);
        if (d < dist) best = i, dist = d;
    }
    return best;
}

// A Direct-To ends when the GPS moves on to another waypoint, or when its waypoint leaves the flight plan. The GPS may
// name the previous waypoint for a moment after a Direct-To, so it has to disagree three times in a row (sync() runs
// once a second).
int direct_mismatches = 0;
void drop_flown_direct() {
    auto marker = split(current_direct(), '\t');
    if (marker.size() != 3) {
        direct_mismatches = 0;
        return;
    }
    std::string live = active_fix();
    bool planned = find_point(PRIMARY, marker[0], to_float(marker[1]), to_float(marker[2])) ||
                   find_point(APPROACH, marker[0], to_float(marker[1]), to_float(marker[2]));
    direct_mismatches = planned && (live.empty() || live == marker[0]) ? 0 : direct_mismatches + 1;
    if (direct_mismatches < 3) return;
    direct_mismatches = 0;
    set_direct(std::string());
}

std::string after_numenr(const std::string& plan) {
    size_t pos = plan.find("\nNUMENR ");
    if (pos == std::string::npos) return std::string();
    size_t eol = plan.find('\n', pos + 1);
    return eol == std::string::npos ? std::string() : plan.substr(eol + 1);
}

void route_action(const std::string& op, const std::string& seg_s, const std::string& index_s, const std::string& id, const std::string& a,
                  const std::string& b, const std::string& expected, const std::string& next_plan) {
    std::string old = plan_text();
    require(old + "\n--GPS--\n" + native_rows() == expected, "Flight plan changed. Reopen Flight Plan");
    if (op == "leg" || op == "to-leg") {
        int seg = int(to_int(seg_s)), index = int(to_int(index_s));
        require(waypoint(seg, index) == id, "GPS leg changed");
        if (op == "leg")
            XPLMSetDestinationFMSFlightPlanEntry(seg, index);
        else
            XPLMSetDirectToFMSFlightPlanEntry(seg, index);
        require(destination(seg) == index, "GPS did not activate the leg");
        std::string marker;
        if (op == "to-leg") {
            auto [lat, lon] = position(seg, index);
            marker = fmt("%s\t%.7f\t%.7f", id.c_str(), double(lat), double(lon));
        }
        set_direct(marker);
        return;
    }
    std::optional<std::tuple<int, int, std::string>> before;
    std::string live = active_fix();
    for (int segment : {APPROACH, PRIMARY}) {
        int i = destination(segment);
        if (i >= 0 && !live.empty() && waypoint(segment, i) == live) {
            before = std::make_tuple(segment, i, waypoint(segment, i));
            break;
        }
    }
    std::string previous_direct = current_direct();
    std::string next_marker;
    save("previous.fms", old);
    try {
        load(next_plan);
        std::string actual = plan_text();
        for (const char* key : {"ADEP", "ADES", "SID", "STAR", "APP", "SIDTRANS", "STARTRANS", "APPTRANS", "DEPRWY", "DESRWY", "NUMENR"})
            if (field(actual, key) != field(next_plan, key)) throw Conflict(std::string("Aircraft rejected route field ") + key);
        auto wanted = split_lines(after_numenr(next_plan));
        auto got = split_lines(after_numenr(actual));
        size_t g = 0;
        for (auto& row : wanted) {
            if (row.empty()) continue;
            while (g < got.size() && got[g].empty()) ++g;
            std::string gotrow = g < got.size() ? got[g++] : "";
            auto w = split(row, ' ');
            auto r = split_ws(gotrow);
            bool ok = w.size() >= 6 && r.size() >= 6 && w[1] == r[1];
            if (ok) {
                try {
                    ok = std::fabs(to_float(r[4]) - to_float(w[4])) < 0.02 && std::fabs(to_float(r[5]) - to_float(w[5])) < 0.02;
                } catch (const BadRequest&) {
                    ok = false;
                }
            }
            require(ok, "GPS waypoint mismatch");
        }
        if (op == "direct") {
            double la = to_float(a), lo = to_float(b);
            auto i = find_point(PRIMARY, id, la, lo);
            require(i.has_value(), "Direct-To target missing in aircraft");
            XPLMSetDirectToFMSFlightPlanEntry(PRIMARY, *i);
            require(destination(PRIMARY) == *i, "GPS did not accept Direct-To");
            next_marker = fmt("%s\t%.7f\t%.7f", id.c_str(), la, lo);
        } else if (before) {
            auto [seg, i, fix] = *before;
            std::optional<int> at = i;
            if (waypoint(seg, i) != fix) {
                at.reset();
                for (int n = 0; n < count(seg); ++n)
                    if (waypoint(seg, n) == fix) {
                        if (at) {
                            at.reset();
                            break;
                        }
                        at = n;
                    }
            }
            if (at && !previous_direct.empty() && first_column(previous_direct) == fix) {
                XPLMSetDirectToFMSFlightPlanEntry(seg, *at);
                next_marker = previous_direct;
            } else if (at && destination(seg) != *at) {
                XPLMSetDestinationFMSFlightPlanEntry(seg, *at);
            }
        }
    } catch (...) {
        load(old);
        if (before && waypoint(std::get<0>(*before), std::get<1>(*before)) == std::get<2>(*before)) {
            // Put back what was flying: a Direct-To stays a Direct-To, not an intercept of the leg.
            if (!previous_direct.empty() && first_column(previous_direct) == std::get<2>(*before))
                XPLMSetDirectToFMSFlightPlanEntry(std::get<0>(*before), std::get<1>(*before));
            else
                XPLMSetDestinationFMSFlightPlanEntry(std::get<0>(*before), std::get<1>(*before));
        }
        throw;
    }
    set_direct(next_marker);
}

void apply(const std::vector<std::string>& args, const std::string& expected, const std::string& next_plan) {
    auto arg = [&](size_t i) { return i < args.size() ? args[i] : std::string(); };
    std::string action = arg(0);
    // Any aircraft whose GPS X-Plane runs itself (G1000, GNS 430/530, the default FMS) answers these calls. plan_text()
    // refuses an aircraft without one, and a GPS that won't take the approach is rolled back below.
    if (action == "route") return route_action(arg(1), arg(2), arg(3), arg(4), arg(5), arg(6), expected, next_plan);
    std::string airport = arg(1), proc = arg(2), runway = arg(3), transition = arg(4), faf = arg(5), first = arg(6), target = arg(7);
    std::string old = plan_text();
    auto numenr = field(old, "NUMENR");
    long long count0 = -1;
    if (numenr) try {
            count0 = to_int(*numenr);
        } catch (const BadRequest&) {
        }
    bool vectors = transition == "Vectors";
    auto matches = [&](const std::string& plan) {
        return field(plan, "ADES") == std::optional<std::string>(airport) && field(plan, "APP") == std::optional<std::string>(proc) &&
               field(plan, "APPTRANS").value_or("Vectors") == transition;
    };
    auto index_of = [&](const std::string& fix) {
        for (int i = 0; i < count(APPROACH); ++i)
            if (waypoint(APPROACH, i) == fix) return i;
        throw Conflict("Fix unavailable on aircraft GPS");
    };
    if (action == "direct-to") {
        require(matches(old), "Select the loaded aircraft approach");
        int i = index_of(target);
        XPLMSetDirectToFMSFlightPlanEntry(APPROACH, i);
        require(destination(APPROACH) == i, "Check GPS destination");
        return;
    }
    require(action == "load-approach" || action == "activate-approach", "Unknown approach action");
    if (!matches(old)) {
        static const std::regex ppos("\n\\d+ PPOS DRCT [^\n]+\n1 ([A-Za-z0-9]+) ADES ");
        std::smatch m;
        bool generated = count0 == 2 && field(old, "DEP") == std::optional<std::string>("PPOS") && std::regex_search(old, m, ppos) &&
                         field(old, "ADES") == std::optional<std::string>(m[1].str()) && !field(old, "SID") && !field(old, "STAR");
        require(count0 == 0 || generated || field(old, "ADES") == std::optional<std::string>(airport), "Existing route has another destination");
        require(!field(old, "STAR") || field(old, "DESRWY") == std::optional<std::string>(runway), "Existing arrival uses another runway");
        std::string live = active_fix();
        int enroute = destination(PRIMARY);
        bool keep = action == "load-approach" && !live.empty() && enroute >= 0 && waypoint(PRIMARY, enroute) == live;
        bool ground = xp::number("sim/flightmodel/failures/onground_any") == 1;
        require(action != "load-approach" || ground || live.empty() || keep, "Activate the replacement for the approach currently being flown");
        std::string plan;
        if (count0 == 0 || (generated && field(old, "ADES") != std::optional<std::string>(airport))) {
            double la = xp::number("sim/flightmodel/position/latitude"), lo = xp::number("sim/flightmodel/position/longitude");
            plan = fmt("I\n1100 Version\nCYCLE %s\nDEP PPOS\nADES %s\nNUMENR 2\n28 PPOS DRCT 0 %.7f %.7f\n1 %s ADES 0 %.7f %.7f\n",
                       field(old, "CYCLE").value_or("").c_str(), airport.c_str(), la, lo, airport.c_str(), to_float(arg(8)), to_float(arg(9)));
        } else {
            static const std::regex drop("\n(DESRWY|APP|APPTRANS) [^\n]*");
            plan = std::regex_replace(old, drop, "");
        }
        static const std::regex ades("(\nADES [^\n]*\n)");
        std::string insert = "$1DESRWY " + runway + "\nAPP " + proc + "\n" + (vectors ? "" : "APPTRANS " + transition + "\n");
        plan = std::regex_replace(plan, ades, insert);
        save("previous.fms", old);
        load(plan);
        std::string check = plan_text();
        save("last-import.fms", check);
        if (!matches(check) || count(APPROACH) == 0 || (!vectors && !first.empty() && waypoint(APPROACH, 0) != first)) {
            load(old);
            if (count0 == 0)
                for (int i = count(PRIMARY) - 1; i >= 0; --i) XPLMClearFMSFlightPlanEntry(PRIMARY, i);
            throw Conflict("Aircraft GPS rejected the approach. Check that the aircraft has a built-in GPS.");
        }
        if (keep && waypoint(PRIMARY, enroute) == live) {
            std::string direct = current_direct();
            if (!direct.empty() && first_column(direct) == live)
                XPLMSetDirectToFMSFlightPlanEntry(PRIMARY, enroute);
            else
                XPLMSetDestinationFMSFlightPlanEntry(PRIMARY, enroute);
        }
    }
    if (action == "activate-approach") {
        int i = 0;
        if (vectors) {
            i = index_of(faf);
            XPLMSetDestinationFMSFlightPlanEntry(APPROACH, i);
        } else {
            require(!first.empty() && waypoint(APPROACH, 0) == first, "First leg unavailable for direct activation");
            XPLMSetDirectToFMSFlightPlanEntry(APPROACH, 0);
        }
        require(destination(APPROACH) == i, "GPS did not activate the selected leg");
    }
}
}  // namespace

void set_output_folder(const fs::path& folder) {
    output_folder = folder;
    std::string marker;
    try {
        marker = strip(read_file(folder / "direct.txt"));
    } catch (const std::exception&) {
        return;  // none saved yet
    }
    std::lock_guard<std::mutex> lock(state_mutex);
    if (split(marker, '\t').size() == 3) state.direct = marker;
}

Snapshot snapshot() {
    std::lock_guard<std::mutex> lock(state_mutex);
    return state;
}

void new_flight() { set_direct(std::string()); }

void sync() {
    std::string plan;
    try {
        plan = plan_text();
    } catch (const std::exception&) {
        std::lock_guard<std::mutex> lock(state_mutex);
        state.valid = false;
        return;
    }
    std::string route = plan + "\n--GPS--\n" + native_rows();
    auto procedure = field(plan, "APP");
    std::vector<std::string> parts = {procedure ? field(plan, "APPTRANS").value_or("Vectors") : "", std::to_string(destination(APPROACH)),
                                      std::to_string(count(PRIMARY)), field(plan, "ADES").value_or(""), procedure.value_or("")};
    std::string value = join(parts, "\n");
    value += "\n" + std::to_string(destination(PRIMARY));
    for (int i = 0; i < count(PRIMARY); ++i) {
        char id[256] = {0};
        float lat = 0, lon = 0;
        XPLMGetFMSFlightPlanEntryInfo(PRIMARY, i, nullptr, id, nullptr, nullptr, &lat, &lon);
        value += fmt("\n%s %.7f %.7f", id, double(lat), double(lon));
    }
    drop_flown_direct();
    std::lock_guard<std::mutex> lock(state_mutex);
    state.valid = true;
    state.route = route;
    state.transition = value;
}

void request(std::vector<std::string> args, const std::string& expected, const std::string& next_plan) {
    main_thread().call(
        [args, expected, next_plan] {
            try {
                apply(args, expected, next_plan);
                std::string action = args.empty() ? "" : args[0];
                if (action == "direct-to" || (action == "activate-approach" && args.size() > 4 && args[4] != "Vectors")) {
                    int i = destination(APPROACH);
                    auto [lat, lon] = position(APPROACH, i);
                    set_direct(fmt("%s\t%.7f\t%.7f", waypoint(APPROACH, i).c_str(), double(lat), double(lon)));
                } else if (action == "activate-approach") {
                    set_direct(std::string());
                }
                sync();
            } catch (const Conflict&) {
                throw;
            } catch (const std::exception& e) {
                throw Conflict(e.what());  // every bridge error reached the panel as a 409 with its message
            }
        },
        3.0);
}

}  // namespace fms
}  // namespace gtn
