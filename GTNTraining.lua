-- Database-selected practice approach on the pilot's built-in C172 G1000 GPS.
local ffi = require("ffi")
ffi.cdef[[
void XPLMLoadFMSFlightPlan(int device, const char *buffer, unsigned int length);
void *XPLMFindDataRef(const char *name);
int XPLMGetDatab(void *ref, void *buffer, int offset, int max);
unsigned int XPLMSaveFMSFlightPlan(int device, char *buffer, unsigned int length);
void XPLMClearFMSFlightPlanEntry(int plan,int index);
int XPLMCountFMSFlightPlanEntries(int plan);
int XPLMGetDestinationFMSFlightPlanEntry(int plan);
void XPLMGetFMSFlightPlanEntryInfo(int plan, int index, int *kind, char *id, int *ref, int *alt, float *lat, float *lon);
void XPLMSetDestinationFMSFlightPlanEntry(int plan, int index);
void XPLMSetDirectToFMSFlightPlanEntry(int plan, int index);
]]
local X = ffi.load(SYSTEM_DIRECTORY .. "Resources/plugins/XPLM.framework/XPLM")
local dir = SYSTEM_DIRECTORY .. "Output/GTNTraining/"
local function save(name, content)
    local f = assert(io.open(dir .. name .. ".tmp", "wb"))
    assert(f:write(content))
    assert(f:close())
    assert(os.rename(dir .. name .. ".tmp", dir .. name))
end
local function snapshot()
    local buf = ffi.new("char[65536]")
    local n = X.XPLMSaveFMSFlightPlan(0, buf, 65536)
    assert(n > 0 and n < 65536, "GPS flight plan unavailable")
    return ffi.string(buf)
end
local function waypoint(plan, i)
    if i < 0 or i >= X.XPLMCountFMSFlightPlanEntries(plan) then return "" end
    local id = ffi.new("char[256]")
    X.XPLMGetFMSFlightPlanEntryInfo(plan, i, nil, id, nil, nil, nil, nil)
    return ffi.string(id)
end
function gtn_training_inspect()
    local s = snapshot()
    save("current.fms", s)
    local names = {}
    for i=0,X.XPLMCountFMSFlightPlanEntries(2)-1 do names[#names+1]=waypoint(2,i) end
    save("approach.txt", table.concat(names,"\n"))
end
create_command("gtn_training/inspect", "Inspect GTN training GPS", "gtn_training_inspect()", "", "")
dataref("gtn_training_ground","sim/flightmodel/failures/onground_any","readonly")
local function field(plan,key)
    return plan:match("\n" .. key .. " ([^%s]+)")
end
local function native_rows()
    local lines = {}
    local id,alt,lat,lon=ffi.new("char[256]"),ffi.new("int[1]"),ffi.new("float[1]"),ffi.new("float[1]")
    for _,segment in ipairs({0,2}) do
        for i=0,X.XPLMCountFMSFlightPlanEntries(segment)-1 do
            X.XPLMGetFMSFlightPlanEntryInfo(segment,i,nil,id,nil,alt,lat,lon)
            lines[#lines+1]=string.format("%d\t%d\t%s\t%d\t%.7f\t%.7f",segment,i,ffi.string(id),alt[0],lat[0],lon[0])
        end
    end
    return table.concat(lines,"\n")
end
local function read_file(name)
    local f=assert(io.open(dir..name,"rb"));local content=f:read("*a");f:close();return content
end
local function find_point(segment,id,a,b)
    local lat,lon=ffi.new("float[1]"),ffi.new("float[1]")
    local best,dist=nil,0.002
    for i=0,X.XPLMCountFMSFlightPlanEntries(segment)-1 do
        if waypoint(segment,i)==id then
            X.XPLMGetFMSFlightPlanEntryInfo(segment,i,nil,nil,nil,nil,lat,lon)
            local d=math.abs(a-lat[0])+math.abs(b-lon[0])
            if d<dist then best,dist=i,d end
        end
    end
    return best
end
local function current_direct()
    local f=io.open(dir.."direct.txt","rb")
    if not f then return "" end
    local value=f:read("*a");f:close();return value
end
local gps_id=X.XPLMFindDataRef("sim/cockpit2/radios/indicators/gps_nav_id")
local function route_action(op,seg,index,id,a,b)
    local old=snapshot()
    assert(old.."\n--GPS--\n"..native_rows()==read_file("route-expected.txt"),"Flight plan changed. Reopen Flight Plan")
    if op=="leg" or op=="to-leg" then
        seg,index=tonumber(seg),tonumber(index)
        assert(waypoint(seg,index)==id,"GPS leg changed")
        if op=="leg" then X.XPLMSetDestinationFMSFlightPlanEntry(seg,index)
        else X.XPLMSetDirectToFMSFlightPlanEntry(seg,index) end
        assert(X.XPLMGetDestinationFMSFlightPlanEntry(seg)==index,"GPS did not activate the leg")
        local marker=""
        if op=="to-leg" then
            local lat,lon=ffi.new("float[1]"),ffi.new("float[1]")
            X.XPLMGetFMSFlightPlanEntryInfo(seg,index,nil,nil,nil,nil,lat,lon)
            marker=string.format("%s\t%.7f\t%.7f",id,lat[0],lon[0])
        end
        save("direct.txt",marker)
        return
    end
    local before={}
    local active_id=ffi.new("char[256]")
    X.XPLMGetDatab(gps_id,active_id,0,255)
    local active_fix=ffi.string(active_id)
    for _,segment in ipairs({2,0}) do
        local i=X.XPLMGetDestinationFMSFlightPlanEntry(segment)
        if i>=0 and active_fix~="" and waypoint(segment,i)==active_fix then before={segment,i,waypoint(segment,i)};break end
    end
    local previous_direct=current_direct()
    local next_marker=""
    local nextplan=read_file("route-next.fms")
    save("previous.fms",old)
    local function load()
        X.XPLMLoadFMSFlightPlan(0,nextplan,#nextplan)
        local actual=snapshot()
        for _,key in ipairs({"ADEP","ADES","SID","STAR","APP","SIDTRANS","STARTRANS","APPTRANS","DEPRWY","DESRWY","NUMENR"}) do
            assert(field(actual,key)==field(nextplan,key),"Aircraft rejected route field "..key)
        end
        local wanted=nextplan:match("\nNUMENR [^\n]*\n(.*)") or ""
        local got=actual:match("\nNUMENR [^\n]*\n(.*)") or ""
        local actualrows=got:gmatch("([^\n]+)")
        for row in wanted:gmatch("([^\n]+)") do
            local _,wid,_,_,wa,wb=row:match("^(%S+) (%S+) (%S+) (%S+) (%S+) (%S+)")
            local gotrow=actualrows() or ""
            local _,gid,_,_,ga,gb=gotrow:match("^(%S+)%s+(%S+)%s+(%S+)%s+(%S+)%s+(%S+)%s+(%S+)")
            assert(wid==gid and math.abs(tonumber(ga)-tonumber(wa))<0.02 and math.abs(tonumber(gb)-tonumber(wb))<0.02,"GPS waypoint mismatch")
        end
        if op=="direct" then
            local i=assert(find_point(0,id,tonumber(a),tonumber(b)),"Direct-To target missing in aircraft")
            X.XPLMSetDirectToFMSFlightPlanEntry(0,i)
            assert(X.XPLMGetDestinationFMSFlightPlanEntry(0)==i,"GPS did not accept Direct-To")
            next_marker=string.format("%s\t%.7f\t%.7f",id,tonumber(a),tonumber(b))
        elseif before[1] then
            local seg,i,fix=unpack(before)
            if waypoint(seg,i)~=fix then
                local found=nil
                for n=0,X.XPLMCountFMSFlightPlanEntries(seg)-1 do
                    if waypoint(seg,n)==fix then
                        if found then found=nil;break end
                        found=n
                    end
                end
                i=found
            end
            if i and previous_direct:match("^([^\t]+)")==fix then
                X.XPLMSetDirectToFMSFlightPlanEntry(seg,i)
                next_marker=previous_direct
            elseif i and X.XPLMGetDestinationFMSFlightPlanEntry(seg)~=i then
                X.XPLMSetDestinationFMSFlightPlanEntry(seg,i)
            end
        end
    end
    local ok,err=pcall(load)
    if not ok then
        X.XPLMLoadFMSFlightPlan(0,old,#old)
        if before[1] and waypoint(before[1],before[2])==before[3] then X.XPLMSetDestinationFMSFlightPlanEntry(before[1],before[2]) end
        error(err)
    end
    save("direct.txt",next_marker)
end
local function apply(action,airport,proc,runway,transition,faf,first,target,lat,lon)
    assert(AIRCRAFT_FILENAME == "Cessna_172SP_G1000.acf" or
           (AIRCRAFT_FILENAME == "T210L.acf" and PLANE_ICAO == "C210") or
           (AIRCRAFT_FILENAME == "Car_Centurion.acf" and PLANE_ICAO == "T210"),
           "Select the C172 G1000, T210L, or Carenado T210M")
    if action=="route" then return route_action(airport,proc,runway,transition,faf,first) end
    local old = snapshot()
    local count = tonumber(field(old,"NUMENR"))
    local vectors = transition == "Vectors"
    local function matches(plan)
        return field(plan,"ADES")==airport and field(plan,"APP")==proc and
            (field(plan,"APPTRANS") or "Vectors")==transition
    end
    local function index_of(fix)
        for i=0,X.XPLMCountFMSFlightPlanEntries(2)-1 do
            if waypoint(2,i)==fix then return i end
        end
        error("Fix unavailable on aircraft GPS")
    end
    if action=="direct-to" then
        assert(matches(old),"Select the loaded aircraft approach")
        local i=index_of(target)
        X.XPLMSetDirectToFMSFlightPlanEntry(2,i)
        assert(X.XPLMGetDestinationFMSFlightPlanEntry(2)==i,"Check GPS destination")
        return
    end
    assert(action=="load-approach" or action=="activate-approach","Unknown approach action")
    if not matches(old) then
        local generated = count==2 and field(old,"DEP")=="PPOS" and old:match("\n%d+ PPOS DRCT [^\n]+\n1 ([%w]+) ADES ")==field(old,"ADES") and not field(old,"SID") and not field(old,"STAR")
        assert(count==0 or generated or field(old,"ADES")==airport,"Existing route has another destination")
        assert(not field(old,"STAR") or field(old,"DESRWY")==runway,"Existing arrival uses another runway")
        local active=ffi.new("char[256]");X.XPLMGetDatab(gps_id,active,0,255)
        local live_id=ffi.string(active)
        local enroute=X.XPLMGetDestinationFMSFlightPlanEntry(0)
        local keep=action=="load-approach" and live_id~="" and enroute>=0 and waypoint(0,enroute)==live_id
        assert(action~="load-approach" or gtn_training_ground==1 or live_id=="" or keep,"Activate the replacement for the approach currently being flown")
        local fms
        if count==0 or (generated and field(old,"ADES")~=airport) then
            fms=string.format("I\n1100 Version\nCYCLE %s\nDEP PPOS\nADES %s\nNUMENR 2\n28 PPOS DRCT 0 %.7f %.7f\n1 %s ADES 0 %.7f %.7f\n",field(old,"CYCLE"),airport,LATITUDE,LONGITUDE,airport,tonumber(lat),tonumber(lon))
        else
            fms=old:gsub("\nDESRWY [^\n]*",""):gsub("\nAPP [^\n]*",""):gsub("\nAPPTRANS [^\n]*","")
        end
        fms=fms:gsub("(\nADES [^\n]*\n)","%1DESRWY "..runway.."\nAPP "..proc.."\n"..(vectors and "" or "APPTRANS "..transition.."\n"))
        save("previous.fms",old)
        X.XPLMLoadFMSFlightPlan(0,fms,#fms)
        local check=snapshot()
        save("last-import.fms",check)
        if not matches(check) or X.XPLMCountFMSFlightPlanEntries(2)==0 or (not vectors and first~="" and waypoint(2,0)~=first) then
            X.XPLMLoadFMSFlightPlan(0,old,#old)
            if count==0 then
                for i=X.XPLMCountFMSFlightPlanEntries(0)-1,0,-1 do X.XPLMClearFMSFlightPlanEntry(0,i) end
            end
            error("Aircraft GPS rejected the approach")
        end
        if keep and waypoint(0,enroute)==live_id then
            if current_direct():match("^([^\t]+)")==live_id then X.XPLMSetDirectToFMSFlightPlanEntry(0,enroute)
            else X.XPLMSetDestinationFMSFlightPlanEntry(0,enroute) end
        end
    end
    if action=="activate-approach" then
        local i=0
        if vectors then
            i=index_of(faf)
            X.XPLMSetDestinationFMSFlightPlanEntry(2,i)
        else
            assert(first~="" and waypoint(2,0)==first,"First leg unavailable for direct activation")
            X.XPLMSetDirectToFMSFlightPlanEntry(2,0)
        end
        assert(X.XPLMGetDestinationFMSFlightPlanEntry(2)==i,"GPS did not activate the selected leg")
    end
end
function gtn_training_request()
    local file=assert(io.open(dir.."request.txt","r"))
    local token=file:read("*l")
    local args={}
    for line in file:lines() do args[#args+1]=line end
    file:close()
    local ok,err=pcall(apply,unpack(args))
    if ok then
        if args[1]=="direct-to" or (args[1]=="activate-approach" and args[5]~="Vectors") then
            local i=X.XPLMGetDestinationFMSFlightPlanEntry(2)
            local lat,lon=ffi.new("float[1]"),ffi.new("float[1]")
            X.XPLMGetFMSFlightPlanEntryInfo(2,i,nil,nil,nil,nil,lat,lon)
            save("direct.txt",string.format("%s\t%.7f\t%.7f",waypoint(2,i),lat[0],lon[0]))
        elseif args[1]=="activate-approach" then save("direct.txt","") end
        gtn_training_sync();gtn_training_inspect()
    end
    save("result.txt",token.."\n"..(ok and "OK" or tostring(err)))
end
create_command("gtn_training/request","Apply tablet procedure selection","gtn_training_request()","","")
local last, last_route
function gtn_training_sync()
    local plan=snapshot()
    local detail=plan.."\n--GPS--\n"..native_rows()
    if detail~=last_route then save("route.txt",detail);last_route=detail end
    local procedure=field(plan,"APP")
    local value=table.concat({procedure and (field(plan,"APPTRANS") or "Vectors") or "",
        X.XPLMGetDestinationFMSFlightPlanEntry(2), X.XPLMCountFMSFlightPlanEntries(0),
        field(plan,"ADES") or "",procedure or ""},"\n")
    if not procedure and not field(plan,"SID") and not field(plan,"STAR") then
        local n=X.XPLMCountFMSFlightPlanEntries(0)
        value=value.."\n"..X.XPLMGetDestinationFMSFlightPlanEntry(0)
        local lat,lon,id=ffi.new("float[1]"),ffi.new("float[1]"),ffi.new("char[256]")
        for i=0,n-1 do
            X.XPLMGetFMSFlightPlanEntryInfo(0,i,nil,id,nil,nil,lat,lon)
            value=value..string.format("\n%s %.7f %.7f",ffi.string(id),lat[0],lon[0])
        end
    end
    if value~=last then save("transition.txt",value);last=value end
end
do_sometimes("gtn_training_sync()")
