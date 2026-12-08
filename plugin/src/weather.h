// Weather for the GTN 750 Weather page: X-Plane 12's own weather, sampled on a grid around the aircraft
// (precipitation, cloud cover and cloud tops), and METARs for the nearby airports. Like the GTN's
// datalink weather it is a picture of the weather the user is flying in, refreshed about once a minute.
#pragma once

#include "common.h"

namespace gtn {
class Nav;

namespace weather {

constexpr int kGrid = 41;           // samples per side
constexpr double kSpacingNm = 5.0;  // between samples: the grid covers 100 NM each way from its center
constexpr double kMaxAgeSec = 60.0;

// The latest picture, sampled again when it is older than a minute or the aircraft has moved 15 NM
// from its center. Any thread; sampling is spread over many frames of the flight loop.
json report(Nav& nav);

// Category from a METAR's visibility and ceiling: VFR, MVFR, IFR, LIFR, or "" when it has neither.
std::string flight_category(const std::string& metar);

}  // namespace weather
}  // namespace gtn
