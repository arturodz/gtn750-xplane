// The web server the tablet and phone talk to. Port of server.py's Handler.
#pragma once

#include <atomic>
#include <thread>

#include "airspace.h"
#include "mapdata.h"
#include "navdata.h"

namespace httplib {
class Server;
}

namespace gtn {

struct Config {
    fs::path install;  // X-Plane folder
    fs::path web;      // folder with index.html and the other panel files
    std::string key;   // pairing key (X-Panel-Key)
    bool require_key = false;
    int port = 8750;
};

class PanelServer {
public:
    explicit PanelServer(Config config);
    ~PanelServer();
    bool start();  // binds the port; false with error() set when that fails
    void stop();
    const std::string& error() const { return error_; }
    const Config& config() const { return config_; }
    Nav& nav() { return nav_; }

private:
    void routes();
    Config config_;
    Nav nav_;
    MapData map_;
    Airspaces airspaces_;
    std::unique_ptr<httplib::Server> http_;
    std::thread thread_, preload_, addresses_;
    std::atomic<bool> listen_done_{true};
    std::mutex control_lock_;
    std::string error_;
    std::string pc_name_;  // this PC's network name, for the Host check
};

std::vector<std::string> local_addresses();         // looks up names: may block, never on the main thread
std::vector<std::string> cached_local_addresses();  // last lookup (empty until the first one ends)
bool is_private_address(const std::string& address);

}  // namespace gtn
