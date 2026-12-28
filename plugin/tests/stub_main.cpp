// Runs the plugin as a desktop web server on a stub XPLM, for tests without X-Plane:
//   GTN_XPLANE=<X-Plane-like folder> GTN_PLUGIN_PATH=<plugin folder>/lin_x64/GTN750.xpl ./gtn750_test_server
#include <atomic>
#include <cmath>
#include <cstring>
#include <chrono>
#include <csignal>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <iterator>
#include <sstream>
#include <string>
#include <vector>
#include <thread>

#include "XPLMDefs.h"
#include "XPLMDataAccess.h"
#include "XPLMNavigation.h"
#include "weather.h"
#include "xplm_stub.h"

extern "C" {
PLUGIN_API int XPluginStart(char*, char*, char*);
PLUGIN_API int XPluginEnable();
PLUGIN_API void XPluginDisable();
PLUGIN_API void XPluginStop();
PLUGIN_API void XPluginReceiveMessage(XPLMPluginID, int, void*);
}

static std::atomic<bool> running{true};

// Per-engine arrays have 16 slots and per-cylinder arrays 16 engines x 12 cylinders, as in X-Plane 12.
static std::vector<double> per_engine(std::vector<double> values) {
    values.resize(16, 0);
    return values;
}
static std::vector<double> per_cylinder(const std::vector<std::vector<double>>& engines) {
    std::vector<double> values(16 * 12, 0);
    for (size_t e = 0; e < engines.size(); ++e)
        for (size_t c = 0; c < engines[e].size(); ++c) values[e * 12 + c] = engines[e][c];
    return values;
}
static void engines(const std::vector<double>& rpm, const std::vector<double>& map, const std::vector<double>& flow_kg_sec,
                    const std::vector<double>& oil_psi, const std::vector<double>& oil_f, const std::vector<std::vector<double>>& egt_c,
                    const std::vector<std::vector<double>>& cht_c) {
    const std::string ind = "sim/cockpit2/engine/indicators/";
    stub_set_number("sim/aircraft/engine/acf_num_engines", double(rpm.size()), xplmType_Int);
    stub_set_array("sim/aircraft/prop/acf_en_type", per_engine(std::vector<double>(rpm.size(), 0)), xplmType_IntArray);
    stub_set_array((ind + "engine_speed_rpm").c_str(), per_engine(rpm), xplmType_FloatArray);
    stub_set_array((ind + "MPR_in_hg").c_str(), per_engine(map), xplmType_FloatArray);
    stub_set_array((ind + "fuel_flow_kg_sec").c_str(), per_engine(flow_kg_sec), xplmType_FloatArray);
    stub_set_array((ind + "oil_pressure_psi").c_str(), per_engine(oil_psi), xplmType_FloatArray);
    stub_set_array((ind + "oil_temperature_deg_C").c_str(), per_engine(oil_f), xplmType_FloatArray);  // acf_oilT_is_C 0: Fahrenheit
    stub_set_number("sim/aircraft/engine/acf_oilT_is_C", 0, xplmType_Int);
    stub_set_array("sim/flightmodel2/engines/EGT_CYL_cel", per_cylinder(egt_c), xplmType_FloatArray);
    stub_set_array("sim/flightmodel2/engines/CHT_CYL_cel", per_cylinder(cht_c), xplmType_FloatArray);
    stub_set_array("sim/flightmodel2/engines/engine_is_burning_fuel", per_engine(std::vector<double>(rpm.size(), 1)), xplmType_IntArray);
    stub_set_array("sim/cockpit2/electrical/bus_volts", {28.1, 28.1, 0, 0, 0, 0}, xplmType_FloatArray);
    stub_set_number("sim/weather/aircraft/temperature_ambient_deg_c", 14, xplmType_Float);
}

// A C172 G1000 sitting near David (MPDA), Panama.
static void single() {
    stub_set_text("sim/aircraft/view/acf_relative_path", "Aircraft/Laminar Research/Cessna 172 SP/Cessna_172SP_G1000.acf");
    engines({2300}, {23.5}, {0.0095}, {72}, {188}, {{690, 702, 684, 711}}, {{182, 191, 178, 195}});
    stub_set_array("sim/cockpit2/electrical/generator_amps", {12, 0}, xplmType_FloatArray);
    stub_set_array("sim/cockpit2/fuel/fuel_quantity", {60, 60, 0, 0, 0, 0, 0, 0, 0}, xplmType_FloatArray);
    stub_set_array("sim/aircraft/overflow/acf_tank_rat", {.5, .5, 0, 0, 0, 0, 0, 0, 0}, xplmType_FloatArray);
    stub_set_array("sim/aircraft/overflow/acf_tank_X", {-3, 3, 0, 0, 0, 0, 0, 0, 0}, xplmType_FloatArray);
    stub_set_number("sim/aircraft/weight/acf_m_fuel_tot", 145, xplmType_Float);
    stub_set_number("sim/flightmodel/weight/m_fuel_total", 120, xplmType_Float);
}

// A turbocharged piston twin with four tanks (GTN_STUB_AIRCRAFT=twin), for the engine panel.
static void twin() {
    stub_set_text("sim/aircraft/view/acf_relative_path", "Aircraft/Test Twin/Test_Twin.acf");
    engines({2400, 2380}, {36.5, 36.2}, {0.0212, 0.0205}, {78, 74}, {190, 196},
            {{740, 752, 735, 760, 748, 745}, {744, 739, 758, 751, 742, 747}}, {{190, 196, 188, 201, 193, 192}, {194, 190, 238, 199, 191, 195}});
    stub_set_number("sim/aircraft/engine/acf_critalt", 6096, xplmType_Float);
    stub_adf_panel = true;
    stub_set_number("sim/cockpit2/radios/actuators/audio_volume_adf1", 0.6, xplmType_Float);
    stub_set_number("CIS/Piper/ADF_btn", 1, xplmType_Int);
    stub_set_number("CIS/Piper/ADF_BFO_btn", 0, xplmType_Int);
    // The test twin has acf/_ITT_is_C 0, so X-Plane reports its TIT in °F.
    stub_set_array("sim/cockpit2/engine/indicators/ITT_deg_C", per_engine({1400, 1421}), xplmType_FloatArray);
    stub_set_array("sim/cockpit2/engine/indicators/fuel_pressure_psi", per_engine({24, 23.5}), xplmType_FloatArray);
    stub_set_array("sim/cockpit2/electrical/generator_amps", {32, 30, 0, 0, 0, 0, 0, 0}, xplmType_FloatArray);
    stub_set_array("sim/cockpit2/fuel/fuel_quantity", {70, 130, 128, 72, 0, 0, 0, 0, 0}, xplmType_FloatArray);
    stub_set_array("sim/aircraft/overflow/acf_tank_rat", {.2, .3, .3, .2, 0, 0, 0, 0, 0}, xplmType_FloatArray);
    stub_set_array("sim/aircraft/overflow/acf_tank_X", {-4.5, -1.8, 1.8, 4.5, 0, 0, 0, 0, 0}, xplmType_FloatArray);
    stub_set_number("sim/aircraft/weight/acf_m_fuel_tot", 495, xplmType_Float);
    stub_set_number("sim/flightmodel/weight/m_fuel_total", 400, xplmType_Float);
    stub_set_number("sim/cockpit2/fuel/fuel_totalizer_sum_kg", 45, xplmType_Float);
}

// Nearby traffic in X-Plane's TCAS target table (slot 0 is the user): one close enough for a traffic
// advisory, one proximate, two further out and one parked on the ground at David.
static void traffic() {
    struct Target {
        const char *id, *type;
        double nm, bearing, rel_ft, vs_fpm, track, kt;
        bool ground;
    };
    const Target targets[] = {{"N512TA", "C172", 0.8, 40, 300, -700, 220, 110, false},
                              {"CMP231", "B738", 3.6, 300, -800, 0, 120, 250, false},
                              {"HP1234", "PA28", 9.0, 160, 2500, 1200, 340, 120, false},
                              {"TAE77", "C208", 18.0, 95, 6400, 0, 270, 160, false},
                              {"N88GD", "BE58", 0.4, 200, -3000, 0, 0, 0, true}};
    const double lat = 8.30, lon = -82.50, ele = 914.4, rad = 3.14159265358979323846 / 180;
    std::vector<double> la(64, 0), lo(64, 0), el(64, 0), vs(64, 0), hp(64, 0), v(64, 0), wow(64, 0), mode_s(64, 0);
    std::string ids(512, '\0'), types(512, '\0');
    la[0] = lat, lo[0] = lon, el[0] = ele;
    size_t i = 1;
    for (const Target& t : targets) {
        la[i] = lat + t.nm * std::cos(t.bearing * rad) / 60;
        lo[i] = lon + t.nm * std::sin(t.bearing * rad) / (60 * std::cos(lat * rad));
        el[i] = ele + t.rel_ft * 0.3048, vs[i] = t.vs_fpm, hp[i] = t.track, v[i] = std::hypot(t.kt / 1.943844, t.vs_fpm / 196.8504), wow[i] = t.ground;
        mode_s[i] = double(0x0A0000 + i);
        ids.replace(i * 8, std::strlen(t.id), t.id);
        types.replace(i * 8, std::strlen(t.type), t.type);
        ++i;
    }
    const std::string P = "sim/cockpit2/tcas/targets/position/";
    stub_set_number("sim/cockpit2/tcas/indicators/tcas_num_acf", double(i), xplmType_Int);
    stub_set_array((P + "lat").c_str(), la, xplmType_FloatArray);
    stub_set_array((P + "lon").c_str(), lo, xplmType_FloatArray);
    stub_set_array((P + "ele").c_str(), el, xplmType_FloatArray);
    stub_set_array((P + "vertical_speed").c_str(), vs, xplmType_FloatArray);
    stub_set_array((P + "hpath").c_str(), hp, xplmType_FloatArray);
    stub_set_array((P + "V_msc").c_str(), v, xplmType_FloatArray);
    stub_set_array((P + "weight_on_wheels").c_str(), wow, xplmType_IntArray);
    stub_set_array("sim/cockpit2/tcas/targets/modeS_id", mode_s, xplmType_IntArray);
    stub_set_bytes("sim/cockpit2/tcas/targets/flight_id", ids);
    stub_set_bytes("sim/cockpit2/tcas/targets/icao_type", types);
}

// A test changes the simulator while the server runs by replacing the file GTN_STUB_SCRIPT names. One command per line:
//   number <dataref> <value>    text <dataref> [value]    array <dataref> <values...>
//   plan <flight plan file>     leg <index>  (the active en route leg)     message <XPLM message>
static void run_script() {
    static const char* file = std::getenv("GTN_STUB_SCRIPT");
    static std::string last;
    if (!file) return;
    std::ifstream in(file, std::ios::binary);
    std::string script((std::istreambuf_iterator<char>(in)), {});
    if (script == last) return;
    last = script;
    std::istringstream lines(script);
    for (std::string line; std::getline(lines, line);) {
        std::istringstream words(line);
        std::string command, name;
        words >> command >> name;
        if (command == "number") {
            double v = 0;
            words >> v;
            stub_set_number(name.c_str(), v, xplmType_Float);
        } else if (command == "text") {
            std::string v;
            words >> v;
            stub_set_text(name.c_str(), v.c_str());
        } else if (command == "array") {
            stub_set_array(name.c_str(), std::vector<double>(std::istream_iterator<double>(words), {}), xplmType_FloatArray);
        } else if (command == "plan") {
            std::ifstream f(name, std::ios::binary);
            std::string plan((std::istreambuf_iterator<char>(f)), {});
            XPLMLoadFMSFlightPlan(0, plan.c_str(), (unsigned int)plan.size());
        } else if (command == "leg") {
            XPLMSetDestinationFMSFlightPlanEntry(XPLMNavFlightPlan(0), std::atoi(name.c_str()));
        } else if (command == "message") {
            XPluginReceiveMessage(0, std::atoi(name.c_str()), nullptr);
        }
    }
}

int main(int argc, char** argv) {
    if (argc == 3 && std::string(argv[1]) == "--flight-category") {
        std::cout << gtn::weather::flight_category(argv[2]) << std::endl;
        return 0;
    }
    std::signal(SIGINT, [](int) { running = false; });
    std::signal(SIGTERM, [](int) { running = false; });
    // Near David (MPDA), Panama.
    stub_set_text("sim/cockpit2/radios/indicators/gps_nav_id", "");
    stub_set_text("sim/cockpit2/radios/indicators/nav1_nav_id", "DAV");
    stub_set_text("sim/cockpit2/radios/indicators/nav1_dme_id", "DAV");
    stub_set_text("sim/cockpit2/radios/indicators/nav2_nav_id", "");
    stub_set_number("sim/flightmodel/position/latitude", 8.30, xplmType_Double);
    stub_set_number("sim/flightmodel/position/longitude", -82.50, xplmType_Double);
    stub_set_number("sim/flightmodel/position/elevation", 914.4, xplmType_Double);
    stub_set_number("sim/cockpit2/radios/actuators/HSI_source_select_pilot", 2, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/com1_frequency_hz_833", 119100, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/com1_standby_frequency_hz_833", 122800, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/com2_frequency_hz_833", 121500, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/com2_standby_frequency_hz_833", 118300, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/nav1_frequency_hz", 11430, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/nav2_frequency_hz", 11000, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/nav2_standby_frequency_hz", 11320, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/adf1_frequency_hz", 362, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/adf1_standby_frequency_hz", 400, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/adf1_power", 2, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/audio_com_selection", 6, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/indicators/nav1_has_dme", 1, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/indicators/nav1_dme_distance_nm", 12.4, xplmType_Float);
    stub_set_number("sim/cockpit2/radios/actuators/nav1_standby_frequency_hz", 11430, xplmType_Int);
    stub_set_number("sim/cockpit2/radios/actuators/transponder_code", 1200, xplmType_Int);
    stub_set_number("sim/time/zulu_time_sec", 14 * 3600 + 30 * 60, xplmType_Float);  // 14:30 UTC on the 8th
    stub_set_number("sim/cockpit2/clock_timer/current_day", 8, xplmType_Int);
    // In flight at 110 kt, 25 minutes after the flight was loaded (Flight Timers, Fuel Planning).
    stub_set_number("sim/flightmodel/position/groundspeed", 56.59, xplmType_Float);
    stub_set_number("sim/flightmodel/failures/onground_any", 0, xplmType_Int);
    stub_set_number("sim/time/total_flight_time_sec", 1500, xplmType_Float);
    stub_set_number("sim/time/timer_elapsed_time_sec", 600, xplmType_Float);
    stub_set_number("sim/time/timer_is_running_sec", 0, xplmType_Int);
    traffic();
    if (const char* aircraft = std::getenv("GTN_STUB_AIRCRAFT"); aircraft && std::string(aircraft) == "twin")
        twin();
    else
        single();
    char name[256], sig[256], desc[256];
    XPluginStart(name, sig, desc);
    XPluginEnable();
    while (running) {
        run_script();
        stub_run_flight_loop();
        std::this_thread::sleep_for(std::chrono::milliseconds(20));
    }
    XPluginDisable();
    XPluginStop();
    return 0;
}
