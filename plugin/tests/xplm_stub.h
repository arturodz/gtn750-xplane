#pragma once
#include <map>
#include <string>
#include <vector>

#include "XPLMDataAccess.h"

void stub_set_number(const char* name, double v, XPLMDataTypeID type);
void stub_set_text(const char* name, const char* text);
void stub_set_bytes(const char* name, const std::string& bytes);
void stub_set_array(const char* name, const std::vector<double>& values, XPLMDataTypeID type);
float stub_run_flight_loop();
extern std::map<std::string, int> stub_commands;
extern int stub_adf_knob;  // >= 0: the aircraft owns adf1_power and only follows the ADF commands
