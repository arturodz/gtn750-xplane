// Airspaces for the Nearest Airspace page, read from OpenAir files in the installed X-Plane:
// "Resources/default data/airspaces" (X-Plane ships usa.txt there) and "Custom Data/Airspaces" (the user's own files).
#pragma once

#include <mutex>

#include "common.h"

namespace gtn {

struct Airspace {
    std::string name, cls, freq, station;
    struct Limit {
        double ft = 0;      // feet; for AGL limits, above the ground
        bool agl = false;
        bool fl = false;
        bool unlimited = false;
    } floor, ceiling;
    std::vector<std::pair<double, double>> points;  // closed boundary, lat/lon degrees
    double min_lat = 90, max_lat = -90, min_lon = 180, max_lon = -180;
};

// One airspace limit as written in OpenAir (AL / AH): SFC, GND, UNL, FL125, 1500ft MSL, 1500 AGL, 300m...
Airspace::Limit parse_limit(const std::string& text);
// Coordinates as OpenAir writes them: "39:29.9 N 119:46.1 W", "39:29:54N 119:46:06W" or "39.4983 N 119.7683 W".
std::optional<std::pair<double, double>> parse_coordinate(const std::string& text);
// Every airspace of one OpenAir file (Windows-1252 unless it starts with a UTF-8 byte order mark).
std::vector<Airspace> parse_openair(const std::string& bytes);

struct Aircraft {
    double lat, lon;
    double ft;                 // altitude, feet MSL
    std::optional<double> agl; // height above the ground, feet, when known
    double track;              // true track, degrees
    double gs;                 // ground speed, knots
};

class Airspaces {
public:
    explicit Airspaces(fs::path install);
    // The airspaces within range_nm of the aircraft, as the Nearest Airspace page lists them.
    json nearest(const Aircraft& a, double range_nm = 100, size_t limit = 25);
    std::vector<fs::path> folders() const;  // where airspace files are read from, in order

private:
    void reload_if_changed();
    fs::path install_;
    std::mutex mutex_;
    std::string stamp_;  // file names, sizes and times of the last load
    double checked_ = -100;
    std::vector<Airspace> spaces_;
};

}  // namespace gtn
