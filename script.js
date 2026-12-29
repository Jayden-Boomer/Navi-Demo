/* Navi Phase II. Pure map, routing and safety modules; browser adapters follow. */
(() => {
"use strict";
const DEFAULTS = Object.freeze({ranking:"fastest",avoidStairs:true,units:"steps",order:"distance",interval:5,volume:80,routines:false,largeText:false,highContrast:false,plan:"none",contactConsent:false,shareLocation:false});
const PLACES = Object.freeze({
 lobby:{name:"Main lobby",floor:1,heading:"east, toward the main corridor",x:66,y:220},
 junction:{name:"Main junction",floor:1,heading:"east, toward the atrium corridor",x:190,y:220},
 atrium:{name:"Atrium",floor:1,heading:"north, toward the atrium entrance",x:330,y:110},
 lift1:{name:"Elevator entrance",floor:1,heading:"east, facing the elevator door",x:405,y:320},
 lift2:{name:"Elevator exit",floor:2,heading:"north, toward the library corridor",x:560,y:320},
 library1:{name:"Library study room",floor:1,heading:"north, facing the study room door",x:190,y:100},
 library2:{name:"Library entrance",floor:2,heading:"east, facing the library door",x:810,y:145}
});
const EDGES=Object.freeze([
 {id:"e1",from:"lobby",to:"junction",meters:9,time:20,turns:0,via:[]},
 {id:"e2",from:"junction",to:"lift1",meters:15,time:34,turns:2,via:[[190,320]],door:true},
 {id:"e3",from:"lift1",to:"lift2",meters:0,time:32,turns:0,via:[],floorChange:true},
 {id:"e4",from:"lift2",to:"library2",meters:12,time:28,turns:1,via:[[560,145]],door:true},
 {id:"e5",from:"junction",to:"library2",meters:20,time:46,turns:0,via:[],stairs:true,floorChange:true,door:true},
 {id:"e6",from:"junction",to:"atrium",meters:14,time:32,turns:1,via:[[330,220]],door:true},
 {id:"e7",from:"atrium",to:"lift1",meters:18,time:40,turns:1,via:[[405,110]],door:true},
 {id:"e8",from:"junction",to:"library1",meters:10,time:24,turns:0,via:[],door:true},
 {id:"e9",from:"library1",to:"junction",meters:10,time:24,turns:0,via:[]}
]);
const edgeById=id=>EDGES.find(e=>e.id===id);
const label=id=>`${PLACES[id].name}, floor ${PLACES[id].floor}`;
const compactLabel=id=>`${PLACES[id].name} · F${PLACES[id].floor}`;
const stats=route=>({time:route.reduce((n,e)=>n+e.time,0),meters:route.reduce((n,e)=>n+e.meters,0),turns:route.reduce((n,e)=>n+e.turns,0),stairs:route.some(e=>e.stairs)});
const timeLabel=n=>n<60?`${Math.ceil(n)} sec`:`${Math.floor(n/60)} min${n%60?` ${Math.round(n%60)} sec`:""}`;
const cleanPreferences=p=>{
 const s={...DEFAULTS};if(!p||typeof p!=="object")return s;
 for(const k of ["avoidStairs","routines","largeText","highContrast","contactConsent","shareLocation"])if(typeof p[k]==="boolean")s[k]=p[k];
 for(const [k,values]of Object.entries({ranking:["fastest","familiar","straightest"],units:["steps","meters","feet"],order:["distance","action"],plan:["none","primary","backup"]}))if(values.includes(p[k]))s[k]=p[k];
 if([5,10,15].includes(Number(p.interval)))s.interval=Number(p.interval);
 if(Number.isFinite(Number(p.volume)))s.volume=Math.max(10,Math.min(100,Number(p.volume)));
 return s;
};
const cleanSaved=items=>Array.isArray(items)?items.filter(s=>s&&["atrium","library1","library2"].includes(s.destination)&&Array.isArray(s.edges)&&s.edges.length>0&&s.edges.length<=9&&s.edges.every(id=>!!edgeById(id))).map(s=>({destination:s.destination,edges:[...s.edges],date:typeof s.date==="string"?s.date.slice(0,10):"",id:`saved-${s.destination}`})).slice(0,10):[];
const RoutePlanner={
 routes(from,to,{blocked,avoidStairs},visited=new Set()){
  if(from===to)return [[]];
  const seen=new Set(visited).add(from);
  return EDGES.filter(e=>e.from===from&&!seen.has(e.to)&&!blocked.has(e.id)&&(!avoidStairs||!e.stairs)).flatMap(e=>RoutePlanner.routes(e.to,to,{blocked,avoidStairs},seen).map(t=>[e,...t]));
 },
 compare(a,b,mode,familiar=new Set()){
  const x=stats(a),y=stats(b),f=r=>r.filter(e=>familiar.has(e.id)).length;
  const first=mode==="familiar"?f(b)-f(a):mode==="straightest"?x.turns-y.turns:0;
  return first||x.time-y.time||x.meters-y.meters||a.map(e=>e.id).join("-").localeCompare(b.map(e=>e.id).join("-"));
 },
 eligible(route,s,p){return route.length>0&&route[0].from===s.location&&route.every((e,i)=>!s.blocked.has(e.id)&&(!p.avoidStairs||!e.stairs)&&(i===0||route[i-1].to===e.from))&&route.at(-1).to===s.destination;}
};
const cameraReasons={blocked:"The camera view is blocked. Clear the lens and face it toward your path.",denied:"Camera permission is denied. Restore permission before resuming.",stale:"No camera frame has arrived for over 1 second. Restore the camera input.",dark:"The camera view is too dark. Improve the lighting or camera view.",bright:"The camera view is too bright. Reduce glare and face the camera forward.",blur:"Three consecutive camera frames are blurred. Steady and refocus the camera.",heading:"The camera is over 30 degrees off the travel heading. Face it toward your path.",range:"Obstacle distance is unknown. Restore a valid range observation.",recovering:"Camera recovery needs three consecutive passing frames."};
const locationReasons={"wrong-floor":"The observed floor conflicts with the map.",ambiguous:"More than one mapped location is possible.",stale:"The accepted position is older than 2 seconds.",heading:"Your heading is missing.",missing:"The position input is missing."};
const SafetyPolicy={
 cameraValid:s=>s.camera.reason===""&&s.camera.passes>=3,
 locationValid:s=>!s.locationFault&&s.positionConfirmed,
 hold(s,p,{allowArrival=false}={}){
  if(s.checkIn)return "The assistance check-in must be resolved first.";
  if(s.pendingPreference)return "Confirm or cancel the pending preference before resuming.";
  if(!SafetyPolicy.cameraValid(s))return cameraReasons[s.camera.reason]||"Wait for three passing camera frames.";
  if(s.locationFault)return `${locationReasons[s.locationFault]} Restore the position and confirm a mapped landmark and heading.`;
  if(!s.positionConfirmed)return "Confirm the mapped location and heading before resuming.";
  if(!s.destination)return "Confirm a destination first.";
  if(allowArrival&&s.location===s.destination)return "";
  if(!RoutePlanner.eligible(s.route,s,p))return "No eligible route is confirmed. Choose another route or clear the closure.";
  return "";
 }
};
const freshSession=()=>({state:"Ready",stage:"ready",location:"lobby",destination:null,candidate:null,positionConfirmed:false,locationFault:"",camera:{reason:"",passes:3},blocked:new Set(),obstacle:null,route:[],options:[],selected:0,preview:[],travelled:[],total:0,pending:null,pendingPreference:null,returnToPaused:false,checkIn:false,incident:null,checkInEnds:0,checkInRemaining:30,helpResult:null,attempts:[],speechAvailable:true,delivery:"success",optional:{light:600,pressureFloor:1},simSeconds:0,prompt:{title:"A little guidance. A clearer way forward.",detail:"Start a trip through our mapped demo building.",tone:"normal"},events:[],saveOffered:true});
function heading(a,b){const x=b[0]-a[0],y=b[1]-a[1],n=Math.hypot(x,y)||1;return[x/n,y/n];}
function turn(a,b){const cross=a[0]*b[1]-a[1]*b[0],dot=a[0]*b[0]+a[1]*b[1];return Math.abs(cross)<.25&&dot>0?"straight":cross>0?"right":"left";}
function points(e){return [[PLACES[e.from].x,PLACES[e.from].y],...e.via,[PLACES[e.to].x,PLACES[e.to].y]];}
function cueFor(route,p){
 const e=route[0],pts=points(e);
 if(e.floorChange)return e.stairs?{title:"Mapped stairs ahead. Stop before the first step.",detail:"Take the stairs to floor 2. Confirm your floor and heading at the exit."}:{title:"Elevator door ahead. Take it to floor 2.",detail:"A planned floor change. Confirm the new floor and heading after the ride."};
 const distance=p.units==="steps"?`${Math.max(1,Math.round(e.meters/.75))} steps`:p.units==="feet"?`${Math.round(e.meters*3.28084)} feet`:`${e.meters} meters`;
 let action="continue straight";
 if(pts.length>2)action=`turn ${turn(heading(pts[0],pts[1]),heading(pts[1],pts[2]))}`;
 else if(route[1]&&!route[1].floorChange){const n=points(route[1]),d=turn(heading(pts.at(-2),pts.at(-1)),heading(n[0],n[1]));if(d!=="straight")action=`stop at the junction, then turn ${d}`;}
 let title=p.order==="distance"?`In ${distance}, ${action}.`:`${action[0].toUpperCase()+action.slice(1)} in ${distance}.`;
 const target=PLACES[e.to].name.toLowerCase();
 let detail=`Toward the ${target}.`;
 if(e.door)detail+=" A mapped door is ahead.";
 if(route[1]?.stairs)detail+=" Mapped stairs follow this segment.";
 if(route[1]?.floorChange&&!route[1].stairs)detail+=" The elevator door follows this segment.";
 return{title,detail,tone:"normal"};
}
class NavigationEngine{
 constructor({preferences,saved,onChange=()=>{},now=()=>Date.now(),setTimer=setTimeout,clearTimer=clearTimeout}={}){
  this.prefs=cleanPreferences(preferences);this.saved=cleanSaved(saved);this.s=freshSession();this.onChange=onChange;this.now=now;this.setTimer=(fn,delay)=>setTimer(fn,delay);this.clearTimer=id=>clearTimer(id);this.timer=null;this.recoveryTimers=[];this.generation=0;this.deferCheckIn=false;
 }
 emit(event={}){this.onChange(event);}
 say(title,detail="",tone="normal",{log=true,speak=true}={}){
  this.s.prompt={title,detail,tone};if(log){this.s.events.unshift({at:this.s.simSeconds,state:this.s.state,text:`${title} ${detail}`.trim()});this.s.events=this.s.events.slice(0,30);}this.emit({type:"prompt",speak,urgent:tone==="danger"||tone==="hold"});
 }
 note(title){this.say(title,this.s.state==="Paused"?this.recoveryDetail():"",this.s.state==="Paused"?"hold":"normal");}
 isLive(){return!["Ready","Ended","Arrived"].includes(this.s.state);}
 cancelTimers(){this.clearTimer(this.timer);this.timer=null;for(const t of this.recoveryTimers)this.clearTimer(t);this.recoveryTimers=[];this.generation++;}
 reset(){this.cancelTimers();this.s=freshSession();this.emit({type:"reset"});}
 start(){if(this.isLive()){this.note("A trip is already open. Stop it before starting another.");return;}this.cancelTimers();this.s=freshSession();this.s.state="Listening";this.s.stage="destination";this.say("Where would you like to go?","Choose the Library, Atrium or Library study room. Confirm the destination before routing.");}
 stop(){this.cancelTimers();const old=this.s.events;this.s=freshSession();this.s.state="Ended";this.s.stage="ended";this.s.events=old;this.say("Navigation ended.","Movement cues and the pending check-in are cancelled. Start when you’re ready.");}
 choose(destination){
  if(!this.isLive()){this.note("Start a new trip first.");return;}
  if(this.s.checkIn){this.note("Resolve the assistance check-in before changing the destination.");return;}
  this.s.returnToPaused=this.s.state==="Paused"||this.s.state==="Guiding"||this.s.positionConfirmed;
  if(this.s.state==="Guiding")this.s.state="Paused";
  this.s.route=[];this.s.options=[];this.s.preview=[];this.s.candidate=null;
  if(!destination){this.s.stage="ambiguous";this.s.pending=null;this.say("Which Library did you mean?","The Library study room on floor 1, or the Library entrance on floor 2? No route starts until you confirm.");return;}
  if(!["library1","library2","atrium"].includes(destination)){this.note("That destination is outside the demo map.");return;}
  this.s.candidate=destination;this.s.stage="confirm-destination";this.s.pending="destination";
  this.say(`Go to ${label(destination)}?`,"Building: Demo building. Confirm this destination, or change your choice.");
 }
 correct(){
  if(!this.isLive()){this.note("Start a trip before making a correction.");return;}
  if(this.s.checkIn){this.note("Resolve the assistance check-in first.");return;}
  this.s.route=[];this.s.preview=[];this.s.options=[];this.s.candidate=null;this.s.pending=null;this.s.stage="destination";if(this.s.state==="Guiding")this.s.state="Paused";
  this.say("Let’s choose the destination again.","Say Library, floor 2, Library study room, or Atrium. The current destination changes only after confirmation.",this.s.state==="Paused"?"hold":"normal");
 }
 confirm(){
  if(this.s.pendingPreference){const change=this.s.pendingPreference;this.s.pendingPreference=null;if(change.type==="defaults")this.setPreferences({...DEFAULTS});else this.setPreferences({...this.prefs,[change.key]:change.value});return;}
  if(this.s.pending==="destination"&&this.s.candidate){
   this.s.destination=this.s.candidate;this.s.candidate=null;this.s.pending="position";this.s.positionConfirmed=false;this.s.stage="confirm-position";
   this.say(`Confirm ${label(this.s.location)}.`,`Building: Demo building. Heading: ${PLACES[this.s.location].heading}.`,this.s.state==="Paused"?"hold":"normal");return;
  }
  if(this.s.pending==="position"){
   if(this.s.checkIn){this.note("Resolve the assistance check-in before confirming your position.");return;}
   if(this.s.locationFault){this.note("Position cannot be confirmed yet.");return;}
   this.s.positionConfirmed=true;this.s.pending=null;
   if(this.s.state==="Listening"){this.options();return;}
   this.s.stage="paused";
   this.say("Floor and heading confirmed.","Guidance is still paused. Resume when all inputs and the route are valid.","hold");return;
  }
  this.note(this.s.stage==="ambiguous"?"Choose the Library floor before confirming.":"There is nothing waiting for confirmation.");
 }
 familiarSet(){return new Set(this.saved.flatMap(r=>r.edges));}
 options({say=true}={}){
  if(!this.s.destination||!this.s.positionConfirmed||this.s.locationFault){this.note("Confirm a valid location and destination before choosing a route.");return;}
  if(this.s.checkIn){this.note("Resolve the assistance check-in first.");return;}
  if(!SafetyPolicy.cameraValid(this.s)){this.s.state="Paused";this.note("Camera recovery is required before choosing a route.");return;}
  if(this.s.location===this.s.destination){this.s.state="Paused";this.s.stage="paused";this.say("You are at the confirmed destination entrance.","Resume to verify arrival with the current camera and position.","hold");return;}
  const all=RoutePlanner.routes(this.s.location,this.s.destination,{blocked:this.s.blocked,avoidStairs:this.prefs.avoidStairs});all.sort((a,b)=>RoutePlanner.compare(a,b,this.prefs.ranking,this.familiarSet()));
  const saved=this.prefs.routines?this.saved.find(r=>r.destination===this.s.destination):null;
  this.s.options=all.map(r=>({route:r,saved:false}));
  if(saved){const ix=this.s.options.findIndex(o=>o.route.map(e=>e.id).join()===saved.edges.join());if(ix>=0){const[o]=this.s.options.splice(ix,1);o.saved=true;this.s.options.unshift(o);}}
  this.s.route=[];this.s.selected=0;this.s.preview=all[0]||[];
  if(!all.length){this.s.state="Paused";this.s.stage="no-route";this.say("No eligible route meets your choices.","Remain stopped. Clear a closure, explicitly change a preference, request help or end the trip. Avoid stairs has not been relaxed.","hold");return;}
  this.s.stage="route-choice";this.s.preview=this.s.options[0].route;
  if(say)this.say(this.s.options[0].saved?"A saved route is available. Use it again?":"Choose the route that works for you.",`${this.s.options.length} eligible ${this.s.options.length===1?"route":"routes"}. ${this.prefs.avoidStairs?"Stairs are excluded.":"Stairs are allowed."} Confirm a route before guidance begins.`,this.s.state==="Paused"?"hold":"normal");
 }
 selectRoute(i){if(this.s.stage!=="route-choice"||!this.s.options[i])return;this.s.selected=i;this.s.preview=this.s.options[i].route;this.emit({type:"selection"});}
 declineSaved(){if(this.s.stage!=="route-choice")return;this.s.options.forEach(o=>o.saved=false);this.s.options.sort((a,b)=>RoutePlanner.compare(a.route,b.route,this.prefs.ranking,this.familiarSet()));this.s.selected=0;this.s.preview=this.s.options[0]?.route||[];this.say("Saved-route suggestion declined.","Choose an eligible route. Your trip has not started.",this.s.state==="Paused"?"hold":"normal");}
 beginRoute(){
  if(this.s.stage!=="route-choice")return;
  const route=this.s.options[this.s.selected]?.route;
  if(!route||!RoutePlanner.eligible(route,this.s,this.prefs)){this.options();return;}
  this.s.route=[...route];this.s.preview=[];this.s.total=route.length+this.s.travelled.length;
  if(this.s.state==="Paused"||this.s.returnToPaused){this.s.state="Paused";this.s.stage="paused";this.say("Eligible route confirmed.","Guidance remains paused. Resume when you’re ready.","hold");return;}
  this.guide();
 }
 guide(){
  const hold=SafetyPolicy.hold(this.s,this.prefs,{allowArrival:true});
  if(hold){this.s.state="Paused";this.s.stage=this.s.checkIn?"check-in":this.s.stage==="confirm-position"?"confirm-position":"paused";this.say("Guidance is paused.",hold,"hold");return;}
  if(this.s.location===this.s.destination){this.s.state="Arrived";this.s.stage="arrived";this.s.route=[];this.s.pending=null;this.say(`You’ve arrived at the ${PLACES[this.s.destination].name.toLowerCase()}.`,`Demo building, floor ${PLACES[this.s.destination].floor}. Your confirmed location matches the mapped entrance. Save this route, start again, or say Stop.`,"arrived");return;}
  this.s.state="Guiding";this.s.stage="guiding";this.s.pending=null;const cue=cueFor(this.s.route,this.prefs);this.say(cue.title,cue.detail);
 }
 advance(){
  if(this.s.state!=="Guiding"){this.note("Next step is available only during guidance.");return;}
  const hold=SafetyPolicy.hold(this.s,this.prefs);if(hold){this.s.state="Paused";this.s.stage="paused";this.say("Stop. Guidance is paused.",hold,"hold");return;}
  const edge=this.s.route.shift();this.s.location=edge.to;this.s.travelled.push(edge);this.s.simSeconds+=edge.time;
  if(edge.floorChange){this.s.state="Paused";this.s.stage="confirm-position";this.s.positionConfirmed=false;this.s.pending="position";this.say("Confirm the new floor and heading.",`You are at ${label(edge.to)}, facing ${PLACES[edge.to].heading}. This planned floor change does not start a check-in.`,"hold");return;}
  this.guide();
 }
 pause(){
  if(!this.isLive()){this.note("Start a trip first.");return;}
  if(this.s.checkIn){this.note("The check-in is active. You can answer, request help or stop.");return;}
  if(this.s.state==="Listening"){this.note("Finish trip setup or say Stop.");return;}
  this.s.state="Paused";if(this.s.stage!=="confirm-position")this.s.stage="paused";this.say("Guidance paused.",this.recoveryDetail(),"hold");
 }
 recoveryDetail(){return SafetyPolicy.hold(this.s,this.prefs,{allowArrival:true})||"Your current inputs are valid. Resume when you’re ready.";}
 resume(){if(this.s.state!=="Paused"){this.note("There is no paused guidance to resume.");return;}this.guide();}
 repeat(){
  if(this.s.state==="Paused"){
   const title=this.s.checkIn?"Are you okay?":this.s.prompt.tone==="hold"||this.s.prompt.tone==="danger"?this.s.prompt.title:"Guidance is paused.";
   const detail=this.s.checkIn?"Say I am okay, request help, or stop. The current timer is unchanged.":this.recoveryDetail();
   this.say(title,detail,this.s.checkIn?"danger":"hold",{log:false});return;
  }
  if(this.s.state==="Guiding"){const hold=SafetyPolicy.hold(this.s,this.prefs);if(hold){this.s.state="Paused";this.s.stage="paused";this.say("Stop. Guidance is paused.",hold,"hold");return;}}
  if(this.s.state==="Guiding"){const cue=cueFor(this.s.route,this.prefs);this.say(cue.title,cue.detail,"normal",{log:false});return;}
  this.say(this.s.prompt.title,this.s.prompt.detail,this.s.prompt.tone,{log:false});
 }
 requireTrip(){if(!this.isLive()||!this.s.destination){this.note("Start and confirm a destination before injecting this event.");return false;}return true;}
 block(type="cart"){
  if(!this.requireTrip())return;
  const e=this.s.route[0]||this.s.preview[0];if(!e){this.note("Choose a route before blocking its next link.");return;}
  this.s.blocked.add(e.id);if(e.id==="e8")this.s.blocked.add("e9");if(e.id==="e9")this.s.blocked.add("e8");
  this.s.obstacle={edge:e.id,type,range:1.5};this.s.state="Paused";if(!this.s.checkIn)this.s.stage="paused";this.s.preview=[];
  if(this.s.checkIn){this.say("The assistance check-in is still active.",`A ${type} also blocks the next link. Resolve the check-in before recovery.`,"danger");return;}
  this.say(`Stop. A ${type} is ahead.`,"It intersects the travel corridor at 1.5 meters. Clear the obstruction or confirm an eligible detour before resuming.","danger");
 }
 clearClosures(){if(!this.requireTrip())return;this.s.blocked.clear();this.s.obstacle=null;if(this.s.checkIn){this.note("Closures cleared. The assistance check-in is still active.");return;}if(this.s.state==="Guiding"){this.s.state="Paused";this.s.stage="paused";}this.say("Mapped closures cleared.","Guidance stays paused. Choose an eligible route if needed, then Resume.","hold");if(this.s.state!=="Paused")this.s.state="Paused";this.emit({type:"render"});}
 closeElevator(){if(!this.requireTrip())return;this.s.blocked.add("e3");this.s.state="Paused";if(!this.s.checkIn)this.s.stage="paused";this.say("The mapped elevator is closed.","The closure is applied before ranking. A stair-free route may no longer exist.","hold");}
 cameraFail(reason="blocked"){
  if(!this.requireTrip())return;for(const t of this.recoveryTimers)this.clearTimer(t);this.recoveryTimers=[];
  this.s.camera={reason:cameraReasons[reason]?reason:"blocked",passes:0};this.s.state="Paused";if(!this.s.checkIn&&this.s.stage!=="confirm-position")this.s.stage="paused";
  this.say("Pause. Check the camera.",cameraReasons[this.s.camera.reason],"hold");
 }
 passingFrame(){
  if(!this.requireTrip())return;
  const wasInvalid=!SafetyPolicy.cameraValid(this.s);if(!wasInvalid){this.note("The camera fixture is already valid.");return;}
  this.s.camera.passes=Math.min(3,this.s.camera.passes+1);this.s.camera.reason=this.s.camera.passes===3?"":"recovering";
  this.say(this.s.camera.passes===3?"Camera checks passed.":`Camera recovery: ${this.s.camera.passes} of 3 passing frames.`,this.s.camera.passes===3?"Position and route are rechecked separately. Guidance stays paused until you Resume.":"Movement remains paused. All three consecutive frames must pass.","hold");
 }
 restoreCamera(){
  if(!this.requireTrip())return;if(SafetyPolicy.cameraValid(this.s)){this.note("Camera checks are already valid.");return;}
  for(const t of this.recoveryTimers)this.clearTimer(t);this.recoveryTimers=[];this.s.camera={reason:"recovering",passes:0};this.say("Checking the restored camera.","Three passing fixture frames at 5 Hz are required. Guidance remains paused.","hold");
  const gen=this.generation;for(let i=1;i<=3;i++)this.recoveryTimers.push(this.setTimer(()=>{if(gen===this.generation&&this.isLive()&&this.s.camera.reason==="recovering")this.passingFrame();},i*200));
 }
 locationFail(reason="wrong-floor"){
  if(!this.requireTrip())return;
  this.s.locationFault=locationReasons[reason]?reason:"wrong-floor";this.s.positionConfirmed=false;this.s.state="Paused";this.s.pending="position";
  if(this.s.checkIn){this.note("The current check-in already covers this unresolved incident.");return;}
  this.beginCheckIn("location");
 }
 restoreLocation(){
  if(!this.requireTrip())return;
  if(!this.s.locationFault){this.note("The position fixture is already restored. Confirm the mapped location if requested.");return;}
  this.s.locationFault="";this.s.positionConfirmed=false;this.s.pending="position";
  if(this.s.checkIn){this.say("Position input restored.","Resolve the check-in, then confirm your location and heading. Guidance stays paused.","hold");return;}
  this.s.stage="confirm-position";this.say(`Confirm ${label(this.s.location)}.`,`Landmark: ${PLACES[this.s.location].name}. Heading: ${PLACES[this.s.location].heading}.`,"hold");
 }
 optionalSignals(){if(!this.requireTrip())return;this.s.optional={light:600,pressureFloor:PLACES[this.s.location].floor};this.say("Optional light and pressure look consistent.","They cannot clear a camera, position or route hold. Required checks and explicit Resume still apply.",this.s.state==="Guiding"?"normal":"hold");}
 beginCheckIn(kind="fall"){
  if(!this.requireTrip())return;
  if(this.s.checkIn){this.s.events.unshift({at:this.s.simSeconds,state:this.s.state,text:"Duplicate incident ignored. The existing check-in and deadline are unchanged."});this.emit({type:"duplicate"});return;}
  this.s.state="Paused";this.s.stage="check-in";this.s.checkIn=true;this.s.incident=kind;this.s.checkInEnds=0;this.s.checkInRemaining=30;this.s.helpResult=null;this.s.attempts=[];
  const why=kind==="location"?locationReasons[this.s.locationFault]:"A suspected motion event was reported by the demo adapter.";
  this.say("Are you okay?",`${why} Say I am okay, request help, or stop. One check-in for this incident; 30 seconds begin when this prompt ends.`,"danger");
  if(!this.deferCheckIn)this.armCheckIn();
 }
 armCheckIn(){if(!this.s.checkIn||this.s.checkInEnds)return;this.s.checkInEnds=this.now()+30000;const gen=this.generation;this.timer=this.setTimer(()=>{if(gen===this.generation)this.resolveCheckIn("timeout");},30000);this.emit({type:"timer"});}
 tick(){if(!this.s.checkIn||!this.s.checkInEnds)return;const left=Math.max(0,Math.ceil((this.s.checkInEnds-this.now())/1000));if(left!==this.s.checkInRemaining){this.s.checkInRemaining=left;this.emit({type:"tick"});}if(left===0)this.resolveCheckIn("timeout");}
 resolveCheckIn(response){
  if(!this.s.checkIn){this.note("There is no check-in waiting for a response.");return;}
  this.clearTimer(this.timer);this.timer=null;this.s.checkIn=false;this.s.checkInEnds=0;this.s.incident=null;
  this.s.stage=this.s.pending==="position"?"confirm-position":"paused";
  if(response==="okay"){this.s.helpResult="cancelled";this.say("Check-in cancelled.",this.s.pending==="position"?"Restore and confirm your mapped position and heading. Guidance remains paused.":"No contact was attempted. Resume when you’re ready.","hold");return;}
  this.contact(response);
 }
 contact(reason="help"){
  if(!this.isLive()){this.note("Start a trip before requesting simulated assistance.");return;}
  if(this.s.checkIn){this.resolveCheckIn("help");return;}
  this.s.state="Paused";if(this.s.stage!=="confirm-position")this.s.stage="paused";this.s.attempts=[];
  const prefix=reason==="timeout"?"No reply after 30 seconds. ":"";
  if(this.prefs.plan==="none"||!this.prefs.contactConsent){this.s.helpResult="no-plan";this.say(`${prefix}No authorized contact plan is saved.`,"No contact was attempted. Ask someone nearby or use your own supported manual contact method. You can configure a fictional plan in Preferences.","hold");return;}
  if(["network","capability"].includes(this.s.delivery)){this.s.helpResult="unavailable";this.say(`${prefix}Simulated contact is unavailable.`,`${this.s.delivery==="network"?"No network connection":"Contact capability is missing"}. No delivery occurred. Ask nearby staff or use your own supported manual contact method.`,"hold");return;}
  const fields=this.prefs.shareLocation?["assistance request","approximate mapped location"]:["assistance request"];
  const attempt=(recipient,status)=>this.s.attempts.push({recipient,status,purpose:"help request",fields:[...fields]});
  if(this.s.delivery==="primary-failure"){
   attempt("Accessibility contact","failed");
   if(this.prefs.plan==="backup"){attempt("Backup accessibility contact","simulated success");this.s.helpResult="backup";this.say(`${prefix}The backup contact received the simulated request.`,"The primary attempt failed. Only authorized fields were included. No real call or message was sent. Guidance remains paused.","hold");}
   else{this.s.helpResult="failed";this.say(`${prefix}The simulated primary delivery failed.`,"No backup is saved. Ask nearby staff or use your own supported manual contact method. No emergency-service action is authorized in this demo.","hold");}
  }else{attempt("Accessibility contact","simulated success");this.s.helpResult="success";this.say(`${prefix}The contact received the simulated request.`,"Only the authorized assistance fields were included. No real call or message was sent. Guidance remains paused.","hold");}
 }
 setPreferences(values){
  this.prefs=cleanPreferences(values);this.emit({type:"persist"});
  if(this.s.checkIn){this.say("Preferences saved.","The active check-in remains paused. Any eventual contact uses the current authorization.","hold");return;}
  if(this.s.state==="Guiding"){this.s.state="Paused";this.s.stage="paused";this.say("Preferences saved. Guidance is paused.","Choose an eligible route again if routing changed, then explicitly Resume.","hold");return;}
  if(this.s.stage==="route-choice"){this.options();return;}
  this.say("Preferences saved.",this.s.state==="Paused"?this.recoveryDetail():"Your confirmed choices apply to future guidance.",this.s.state==="Paused"?"hold":"normal");
 }
 requestPreference(key,value){if(this.s.checkIn){this.note("Resolve the check-in before starting a preference dialogue. Authorization can still be revoked in Preferences.");return;}if(key==="contactConsent"&&value&&this.prefs.plan==="none"){this.note("Choose a fictional contact plan before authorizing it.");return;}if(key==="shareLocation"&&value&&(!this.prefs.contactConsent||this.prefs.plan==="none")){this.note("Location sharing requires a selected contact plan and purpose-specific authorization first.");return;}if(this.s.state==="Guiding"){this.s.state="Paused";this.s.stage="paused";}this.s.pendingPreference={type:"preference",key,value};this.say(`Use ${settingValue(key,value)}?`,"Say Confirm to save, or Cancel to keep the current preference.",this.s.state==="Paused"?"hold":"normal");}
 saveRoute(){
  if(this.s.state!=="Arrived"||!this.s.travelled.length||!this.s.destination){this.note("Finish a trip before saving its route.");return;}
  const r={destination:this.s.destination,edges:this.s.travelled.map(e=>e.id),date:new Date(this.now()).toISOString().slice(0,10),id:`saved-${this.s.destination}`};
  this.saved=[r,...this.saved.filter(x=>x.destination!==r.destination)];this.s.saveOffered=false;this.emit({type:"persist"});this.say("Route saved.","Its links are now in your approved familiar set. It will be rechecked against closures and stair preferences before reuse.","arrived");
 }
 forgetRoute(id){this.saved=this.saved.filter(r=>r.id!==id);this.emit({type:"persist"});}
 command(raw){
  let c=raw.trim().toLowerCase().replace(/[,.!?“”]/g,"").replace(/\s+/g," ").slice(0,200);

  if(c==="start navi"||c==="new trip")c="start";
  if(c==="where am i"){
   if(!this.isLive()){this.note("Start a trip to confirm your location.");return true;}
   if(this.s.state==="Paused"||!SafetyPolicy.locationValid(this.s)){this.note("Your location is not ready for guidance. "+this.recoveryDetail());return true;}
   this.say(`You are at ${label(this.s.location)}.`,`Facing ${PLACES[this.s.location].heading}. Say Repeat for the next instruction.`);return true;
  }
  if(c==="next route"){
   if(this.s.stage!=="route-choice"){this.note("Choose a destination and confirm your location before comparing routes.");return true;}
   this.selectRoute((this.s.selected+1)%this.s.options.length);
   const o=this.s.options[this.s.selected],st=stats(o.route);
   this.say(`Route ${this.s.selected+1} of ${this.s.options.length}.`,`${st.stairs?"Includes stairs.":"No stairs."} ${timeLabel(st.time)}. Say Use this route to confirm.`,this.s.state==="Paused"?"hold":"normal");return true;
  }
  const exact={start:()=>this.start(),confirm:()=>this.confirm(),yes:()=>this.confirm(),repeat:()=>this.repeat(),pause:()=>this.pause(),resume:()=>this.resume(),stop:()=>this.stop(),help:()=>this.contact(),"i need help":()=>this.contact(),"i am okay":()=>this.resolveCheckIn("okay"),okay:()=>this.resolveCheckIn("okay"),"im okay":()=>this.resolveCheckIn("okay"),"next step":()=>this.advance(),"next":()=>this.advance(),"find another route":()=>this.options(),route:()=>this.options(),"begin navigation":()=>this.beginRoute(),"use this route":()=>this.beginRoute(),"save route":()=>this.saveRoute(),"save this route":()=>this.saveRoute(),"no thanks":()=>this.declineSaved(),correction:()=>this.correct(),"change destination":()=>this.correct(),"library":()=>this.choose(null),"library floor 2":()=>this.choose("library2"),"library floor two":()=>this.choose("library2"),"library floor 1":()=>this.choose("library1"),"study room":()=>this.choose("library1"),"library study room":()=>this.choose("library1"),atrium:()=>this.choose("atrium")};
  if(exact[c]){exact[c]();return true;}
  if(c==="cancel"){this.s.pendingPreference=null;this.say("Change cancelled.","Your saved preferences are unchanged. Any trip confirmation is still required.",this.s.state==="Paused"?"hold":"normal");return true;}
  if(c==="restore defaults"){if(this.s.checkIn){this.note("Resolve the check-in before restoring defaults.");return true;}if(this.s.state==="Guiding"){this.s.state="Paused";this.s.stage="paused";}this.s.pendingPreference={type:"defaults"};this.say("Restore default preferences?","Say Confirm to restore, or Cancel to keep your choices.",this.s.state==="Paused"?"hold":"normal");return true;}
  const settings={"avoid stairs":["avoidStairs",true],"allow stairs":["avoidStairs",false],"fastest":["ranking","fastest"],"familiar":["ranking","familiar"],"fewest turns":["ranking","straightest"],"straightest":["ranking","straightest"],"disable suggestions":["routines",false],"enable suggestions":["routines",true],"change distance to feet":["units","feet"],"use feet":["units","feet"],"use meters":["units","meters"],"use steps":["units","steps"],"action first":["order","action"],"distance first":["order","distance"],"revoke sharing":["shareLocation",false],"revoke contact permission":["contactConsent",false]};
  if(settings[c]){this.requestPreference(...settings[c]);return true;}
  const access={"use primary contact plan":["plan","primary"],"use backup contact plan":["plan","backup"],"no contact plan":["plan","none"],"authorize help contact":["contactConsent",true],"allow location sharing":["shareLocation",true],"disable location sharing":["shareLocation",false],"larger text":["largeText",true],"standard text":["largeText",false],"higher contrast":["highContrast",true],"standard contrast":["highContrast",false],"use fastest":["ranking","fastest"],"most familiar":["ranking","familiar"]};
  if(access[c]){this.requestPreference(...access[c]);return true;}
  let m=c.match(/^(?:change |set )?(?:speech )?volume(?: to)? (\d+)(?: percent|%)?$/);if(m&&+m[1]>=10&&+m[1]<=100){this.requestPreference("volume",+m[1]);return true;}
  m=c.match(/^(?:change |set )?prompt interval(?: to)? (5|10|15)(?: seconds)?$/);if(m){this.requestPreference("interval",+m[1]);return true;}
  this.note("I didn’t recognize that command. Try Repeat, Pause, Resume, Stop, Help, Library floor 2, Atrium or a preference command.");return false;
 }
}
function settingValue(key,value){const names={ranking:{fastest:"the fastest eligible route",familiar:"the most familiar route",straightest:"the route with fewest turns"},units:{steps:"steps",meters:"meters",feet:"feet"},order:{distance:"distance before action",action:"action before distance"},plan:{none:"no saved plan",primary:"Accessibility contact",backup:"Accessibility contact and backup"}};if(names[key])return names[key][value];if(key==="volume")return `${value}% speech volume`;if(key==="interval")return `${value}-second routine prompt intervals`;const bools={avoidStairs:["stairs allowed","avoid stairs"],routines:["suggestions off","suggestions on"],largeText:["standard text","larger text"],highContrast:["standard contrast","higher contrast"],contactConsent:["contact authorization revoked","help contact authorized"],shareLocation:["location sharing off","location sharing for help requests"]};return bools[key]?.[value?1:0]||String(value);}
class RetentionPolicy{
 constructor(){this.consent=false;this.item=null;this.minute=0;}
 capture(){if(!this.consent)return false;this.item={id:"fictional-visual-01",purpose:"retention demonstration",capture:0,expires:60};this.minute=0;return true;}
 at(minute){this.minute=minute;if(this.item&&minute>=this.item.expires)this.item=null;return!!this.item;}
 revoke(){this.consent=false;this.item=null;}
}
globalThis.NaviCore={DEFAULTS,PLACES,EDGES,RoutePlanner,SafetyPolicy,NavigationEngine,RetentionPolicy,cleanPreferences,cleanSaved,stats,timeLabel,cueFor,settingValue};
if(typeof document==="undefined")return;
/* Browser UI, storage and output adapters. */
const $=id=>document.getElementById(id),esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const icon=(name,cls="")=>`<svg class="icon ${cls}" aria-hidden="true"><use href="Images/icons.svg#i-${name}"/></svg>`;
const btn=(action,text,kind="primary",extra="")=>`<button type="button" class="${kind} full" data-action="${action}" ${extra}>${text}</button>`;
const storage={ok:true,load(){try{const p=JSON.parse(localStorage.getItem("navi-phase2-preferences")||"null"),s=JSON.parse(localStorage.getItem("navi-phase2-saved")||"[]");return{preferences:p,saved:s};}catch{this.ok=false;return{};}},save(engine){try{localStorage.setItem("navi-phase2-preferences",JSON.stringify(engine.prefs));localStorage.setItem("navi-phase2-saved",JSON.stringify(engine.saved));}catch{this.ok=false;}}};
const app=new NavigationEngine({...storage.load(),onChange:changed});globalThis.NaviDemo={engine:app};
const speech={enabled:false,voice:null,current:null,cancel(){const previous=this.current;this.current=null;if(previous){previous.onend=null;previous.onerror=null;}if("speechSynthesis"in window)window.speechSynthesis.cancel();},speak(text,done=()=>{}){this.cancel();if(!this.enabled||!this.voice){done();return;}const u=new SpeechSynthesisUtterance(text);this.current=u;u.voice=this.voice;u.volume=app.prefs.volume/100;u.rate=1;let finished=false;const end=()=>{if(finished||this.current!==u)return;finished=true;this.current=null;done();};u.onend=end;u.onerror=end;window.speechSynthesis.speak(u);}};
let page="navigate",autoTimer=null,toastTimer=null,dialogAction=null;
let announcedMode=null,announcementsSuspended=false;
const retention=new RetentionPolicy();
function toast(text){$("toast").textContent=text;$("toast").hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").hidden=true,4200);}
function changed(event){
 if(event.type==="persist")storage.save(app);
 if(event.type==="reset"||app.s.state!=="Guiding")stopAuto();
 if(event.type==="tick"){const out=$("check-countdown");if(out)out.textContent=`${app.s.checkInRemaining} seconds remaining`;return;}
 const focused=document.activeElement;const focusAction=focused?.dataset?.action,focusId=focused?.id,focusVerbal=focused?.dataset?.verbal,hadTravelerFocus=focused?.closest?.("#traveler-actions");
 render();
 if(event.type==="prompt"&&page==="navigate")$("phone-scroll").scrollTop=0;
 if(hadTravelerFocus){const same=focusId?$(focusId):Array.from($("traveler-actions").querySelectorAll("button")).find(e=>focusVerbal?e.dataset.verbal===focusVerbal:e.dataset.action===focusAction);const next=same||$("traveler-actions").querySelector("button");if(next)next.focus({preventScroll:true});else{$("prompt-title").setAttribute("tabindex","-1");$("prompt-title").focus({preventScroll:true});}}
 if(event.type==="prompt"){
  if(event.speak!==false)announceCurrent({urgent:event.urgent});
  else if(app.s.checkIn)app.armCheckIn();
 }
 if(event.type==="reset"){speech.cancel();announcedMode=null;}
 if(app.s.state==="Guiding")scheduleAuto();
}
app.deferCheckIn=true;
function routeName(route){return route.some(e=>e.stairs)?"Mapped stairs":route.some(e=>e.id==="e7")?"Via the atrium & elevator":route.some(e=>e.floorChange)?"Main corridor & elevator":app.s.destination==="atrium"?"Atrium corridor":"Main corridor & study room";}
function render(){
 const s=app.s,p=app.prefs;document.body.classList.toggle("large-text",p.largeText);document.body.classList.toggle("high-contrast",p.highContrast);
 $("storage-note").hidden=storage.ok;$("state-badge").textContent=s.state=== "Ready"?"Listening":s.state=== "Ended"?"Trip ended":s.state;$("guide-face").dataset.tone=s.prompt.tone;
 document.querySelector(".phone-screen").dataset.state=s.state;document.querySelector(".phone-screen").dataset.mode=s.state==="Ready"?"Listening":s.state;document.querySelector(".phone-screen").dataset.stage=s.stage;document.querySelector(".phone-screen").dataset.checkIn=String(s.checkIn);
 $("header-stop").hidden=["Ready","Ended"].includes(s.state);
 $("phone-route-label").textContent=s.checkIn?"One check-in. You stay in control.":s.state==="Arrived"?s.destination?label(s.destination):"Destination reached":s.destination?`${PLACES[s.destination].name} · Floor ${PLACES[s.destination].floor}`:s.state==="Listening"?"Choose your destination.":"Your indoor navigation companion.";
 $("guide-symbol").innerHTML=icon(s.state==="Arrived"?"check":s.state==="Guiding"?"arrow-up":s.checkIn?"heart":s.state==="Paused"?"pause":"mic");
 $("guide-kicker").textContent=s.state==="Guiding"?"Your next step":s.state==="Paused"?s.checkIn?"Checking in with you":"Take your time":s.state==="Listening"?"Let’s get you there":s.state==="Arrived"?"You’re in the right place":"Here when you’re ready";
 const accessiblePrompt=friendlyPrompt();$("prompt-title").textContent=accessiblePrompt.title;$("prompt-detail").textContent=accessiblePrompt.detail;
 $("summary-location").textContent=compactLabel(s.location);$("summary-dest").textContent=s.destination?compactLabel(s.destination):"Not selected";
 const route=s.route.length?s.route:s.preview;$("summary-time").textContent=route.length?`${timeLabel(stats(route).time)} · ${stats(route).meters} m`:s.state==="Arrived"?"Destination reached":"Awaiting your choice";$("summary-time-label").textContent=route.length?"Estimated remaining":"Route";
 $("input-strip").innerHTML=`<span class="${SafetyPolicy.cameraValid(s)?"":"bad"}">${icon("camera")}Camera: ${SafetyPolicy.cameraValid(s)?"valid fixture":s.camera.reason==="recovering"?`${s.camera.passes}/3 frames`:"on hold"}</span><span class="${s.locationFault||(!s.positionConfirmed&&s.destination)?"bad":""}">${icon("pin")}Position: ${s.locationFault?"uncertain":s.positionConfirmed?"confirmed":"not confirmed"}</span><span>${icon("shield")}${p.avoidStairs?"Stairs excluded":"Stairs allowed"}</span>`;
 renderActions();drawMap();renderProgress();renderEvents();renderConversation();
 $("session-controls").hidden=["Ready","Ended"].includes(s.state);$("pause-button").disabled=false;
 $("scenario-camera").innerHTML=icon("camera")+`<span>${SafetyPolicy.cameraValid(s)?"Lose camera":"Restore camera"}</span>`;$("scenario-camera").setAttribute("aria-pressed",String(!SafetyPolicy.cameraValid(s)));
 $("scenario-location").innerHTML=icon("floor")+`<span>${s.locationFault?"Restore position":"Wrong floor"}</span>`;$("scenario-location").setAttribute("aria-pressed",String(!!s.locationFault));
 $("scenario-obstacle").setAttribute("aria-pressed",String(s.blocked.size>0));
 $("delivery-fixture").value=s.delivery;
 $("command-hint").textContent=s.speechAvailable?"Voice input is simulated. Commands use the same checks as the buttons.":"Speech input unavailable. Accessible buttons and typed commands are available.";
 if(page==="saved")renderSaved();
}
function destinations(){return `<div class="setup-heading">${icon("pin")}<h3>Where would you like to go?</h3></div><div class="dest-list">${[["library2","Library","Floor 2","book"],["atrium","Atrium","Floor 1","leaf"],["library1","Study room","Library · Floor 1","book"]].map(([id,title,detail,i])=>`<button type="button" class="dest-button" data-destination="${id}"><span class="dest-icon">${icon(i)}</span><span><b>${title}</b><small>${detail}</small></span></button>`).join("")}</div>`;}
function friendlyPrompt(){
 const s=app.s,p=app.prefs;
 let title=s.prompt.title,detail=s.prompt.detail;
 const ordinary=!s.pendingPreference&&s.prompt.tone!=="danger";
 if(s.stage==="ready"&&s.prompt.title==="A little guidance. A clearer way forward."){title="A clearer way forward.";detail="Start Navi. Then say where you’d like to go.";}
 else if(s.stage==="ended"&&s.prompt.title==="Navigation ended."){title="Your trip has ended.";detail="Start Navi whenever you’re ready.";}
 else if(s.checkIn){title="Are you okay?";detail=s.incident==="location"?"Your location is uncertain. Say ‘I am okay’ or ‘I need help’.":"A possible fall was detected. Say ‘I am okay’ or ‘I need help’.";}
 else if(s.stage==="destination"&&ordinary&&/^(Where would|Let’s choose)/.test(title)){title="Where would you like to go?";detail=p.routines&&app.saved.length?`Your saved destination is ${label(app.saved[0].destination)}. Say its name or a different destination.`:"Say your destination.";}
 else if(s.stage==="ambiguous"&&ordinary&&title==="Which Library did you mean?"){title="Which Library?";detail="The study room on floor 1, or the Library entrance on floor 2?";}
 else if(s.stage==="confirm-destination"&&ordinary&&title.startsWith("Go to ")){title=s.candidate==="library2"?"Library, floor 2?":s.candidate==="library1"?"Study room, floor 1?":"Atrium, floor 1?";detail="In the Demo building. Say ‘Yes’ to confirm, or ‘Change destination’.";}
 else if(s.stage==="confirm-position"&&ordinary&&!s.locationFault&&title.startsWith("Confirm ")){title="Confirm your location.";detail=`${label(s.location)}. Facing ${PLACES[s.location].heading}. Say ‘Confirm’ when this is correct.`;}
 else if(s.stage==="route-choice"&&ordinary&&s.options.length&&/^(Choose the route|A saved route|Route \d+ of|Saved-route suggestion)/.test(title)){const o=s.options[s.selected],st=stats(o.route);title=o.saved?"Use your saved route?":o.route.some(e=>e.stairs)?"Use the stairs route?":o.route.some(e=>e.floorChange)?"Use the elevator route?":"Use this route?";detail=`${routeName(o.route)}. ${timeLabel(st.time)}. ${st.stairs?"Includes stairs.":"No stairs."} Say ‘Use this route’${s.options.length>1?" or ‘Next route’":""}.`;}
 else if(s.state==="Guiding"){detail=detail.split(" Next step advances")[0];}
 else if(s.state==="Arrived"){title=s.saveOffered?"You’ve arrived.":"Route saved.";detail=`${label(s.destination)}. ${s.saveOffered?"Say ‘Save this route’ or ‘Stop’.":"Say ‘Stop’ to finish your trip."}`;}
 else if(s.state==="Paused"&&!s.pendingPreference){
  if(s.camera.reason&&s.prompt.title==="Pause. Check the camera."){title="Please check the camera.";detail=`Stand still. ${cameraReasons[s.camera.reason]} Say ‘Resume’ after the checks pass.`;}
  else if(s.camera.reason==="recovering"){title="Checking the camera.";detail=`${s.camera.passes} of 3 checks passed. Stay still until all checks pass, then say ‘Resume’.`;}
  else if(s.prompt.title==="Camera checks passed."){title="Camera clear.";detail="Guidance is still paused. Say ‘Resume’ when you’re ready.";}
  else if(s.prompt.title==="Guidance paused."&&!SafetyPolicy.hold(s,p,{allowArrival:true})){title="Guidance paused.";detail="Take your time. Say ‘Resume’ when you’re ready.";}
 }
 detail=detail.replace(/fixture frames/g,"frames").replace(/fixture/g,"observation").replace(/at 5 Hz /g,"").replace(/This planned floor change does not start a check-in\./g,"").replace(/Configure an authorized fictional plan in Preferences\./g,"Choose an authorized help plan in Settings.");
 return{title,detail,state:s.state==="Ready"?"Listening":s.state==="Ended"?"Trip ended":s.state};
}
function renderActions(){
 const s=app.s;let html="";
 const sayButton=(phrase,label=phrase,kind="primary")=>`<button type="button" class="${kind} full" data-verbal="${esc(phrase)}">${esc(label)}</button>`;
 if(s.pendingPreference)html=`<div class="button-stack">${sayButton("Confirm")}${sayButton("Cancel","Cancel","secondary")}</div>`;
 else if(["ready","ended"].includes(s.stage))html=sayButton("Start Navi","Start Navi");
 else if(s.checkIn)html=`<p class="countdown" id="check-countdown">${s.checkInEnds?`${s.checkInRemaining} seconds to reply`:"30 seconds to reply after the question"}</p><div class="button-stack">${sayButton("I am okay")}${sayButton("I need help","I need help","secondary")}</div>`;
 else if(["destination","ambiguous","confirm-destination"].includes(s.stage))html="";
 else if(s.stage==="confirm-position")html=s.locationFault?`<p class="voice-hint">Waiting for a reliable location.</p>`:sayButton("Confirm","Confirm location");
 else if(s.stage==="route-choice")html=`<div class="button-stack">${sayButton("Use this route")}${s.options.length>1?sayButton("Next route","Hear another route","secondary"):""}</div>`;
 else if(s.state==="Guiding")html=sayButton("Pause","Pause guidance");
 else if(s.state==="Arrived")html=`<div class="button-stack">${sayButton("Stop","End trip")}${s.saveOffered?sayButton("Save this route","Save this route","secondary"):""}</div>`;
 else if(s.state==="Paused")html=`<div class="button-stack">${sayButton("Resume","Resume guidance")}${s.blocked.size||!s.route.length?sayButton("Find another route","Find another route","secondary"):""}</div>`;
 $("traveler-actions").innerHTML=html;
}
function contextualReplies(){
 const s=app.s;
 if(s.pendingPreference)return["Confirm","Cancel"];
 if(["ready","ended"].includes(s.stage))return["Start Navi"];
 if(s.checkIn)return["I am okay","I need help","Stop"];
 if(s.stage==="destination")return[...new Set([...(app.prefs.routines&&app.saved.length?[app.saved[0].destination==="library2"?"Library, floor 2":app.saved[0].destination==="atrium"?"Atrium":"Study room"]:[]),"Library, floor 2","Atrium","Study room","Library"])];
 if(s.stage==="ambiguous")return["Library, floor 2","Study room"];
 if(s.stage==="confirm-destination")return["Yes","Change destination"];
 if(s.stage==="confirm-position")return s.locationFault?["Repeat","I need help"]:["Confirm","Repeat"];
 if(s.stage==="route-choice")return["Use this route",...(s.options.length>1?["Next route"]:[]),"Avoid stairs","Fastest","Most familiar","Fewest turns"];
 if(s.state==="Guiding")return["Pause","Repeat","Where am I?","I need help"];
 if(s.state==="Arrived")return[...(s.saveOffered?["Save this route"]:[]),"Stop","New trip"];
 if(s.state==="Paused")return["Resume","Repeat",...(s.blocked.size||!s.route.length?["Find another route"]:[]),"I need help"];
 return["Repeat","Stop"];
}
function renderConversation(){
 const s=app.s,prompt=friendlyPrompt();
 $("audible-prompt").textContent=prompt.title;
 $("response-stage").textContent=s.checkIn?"Waiting for a check-in reply":s.state==="Guiding"?"Listening for a command":"Choose a reply below";
 const focused=document.activeElement,oldPhrase=focused?.dataset?.verbal,inResponses=focused?.closest?.("#response-buttons");
 const replies=contextualReplies();if(app.isLive()&&!replies.includes("Stop"))replies.push("Stop");
 $("response-buttons").innerHTML=replies.map(phrase=>`<button type="button" data-verbal="${esc(phrase)}">${icon("mic")}“${esc(phrase)}”</button>`).join("");
 if(inResponses){const replacement=[...$("response-buttons").querySelectorAll("button")].find(b=>b.dataset.verbal===oldPhrase)||$("response-buttons").querySelector("button");replacement?.focus({preventScroll:true});}
 $("pause-button").dataset.verbal="Repeat";$("pause-button").innerHTML=icon("repeat")+"Repeat";
 $("pause-button").disabled=false;
}
function announceCurrent({urgent=false,forceMode=false}={}){
 if(announcementsSuspended)return;
 const p=friendlyPrompt(),prefix=forceMode||p.state!==announcedMode?`${p.state}. `:"",text=`${prefix}${p.title} ${p.detail}`;
 announcedMode=p.state;
 const node=urgent?$("live-alert"):$("live-status");$("live-alert").textContent="";$("live-status").textContent="";node.textContent=text;
 const token=app.generation;
 speech.speak(text,()=>{if(token===app.generation&&app.s.checkIn)app.armCheckIn();});
}
function speakCurrent(options={}){announceCurrent(options);}
function enableLocalSpeech(){
 if(!$("speech").checked)return;
 const voices="speechSynthesis"in window?window.speechSynthesis.getVoices():[];
 speech.voice=voices.find(v=>v.localService&&/^en\b/i.test(v.lang))||voices.find(v=>v.localService);
 speech.enabled=!!speech.voice;app.deferCheckIn=speech.enabled;
 $("speech-status").textContent=speech.voice?"On-device audio is on. Replies are simulated; no microphone is used.":"No on-device voice is available yet. Guidance text and simulated replies still work.";
 if(app.s.checkIn&&!speech.enabled)app.armCheckIn();
}
function verbalReply(phrase){
 enableLocalSpeech();
 const raw=phrase.trim(),c=raw.toLowerCase().replace(/[,.!?“”]/g,"").replace(/\s+/g," ");
 $("response-echo").textContent=`You said: “${raw}”`;
 if(c==="stop"){$("confirm-dialog").open&&$("confirm-dialog").close();dialogAction=null;}
 const aliases={"start navi":"start","new trip":"start","study room floor 1":"study room","yes that is correct":"confirm","confirm location":"confirm","confirm my location":"confirm","confirm floor and heading":"confirm","yes lobby confirmed":"confirm","yes floor 2 confirmed":"confirm","no change destination":"change destination","take me to the library":"library","take me to the library floor 2":"library floor 2","go to the atrium":"atrium","im fine":"i am okay"};
 const command=aliases[c]||c;
 if(["open settings","settings","preferences"].includes(command)){if(app.s.state==="Guiding")app.pause();showPage("preferences");return;}
 if(["saved routes","open routes"].includes(command)){if(app.s.state==="Guiding")app.pause();showPage("saved");return;}
 if(["back to navigation","navigate"].includes(command)){showPage("navigate");return;}
 showPage("navigate",{focus:false});
 app.command(command);
 if(app.s.checkIn&&!speech.enabled)app.armCheckIn();
}
function previewMode(mode){
 stopAuto();speech.cancel();announcementsSuspended=true;
 try{
  app.reset();showPage("navigate",{focus:false});$("response-echo").textContent=`Loaded the ${mode.toLowerCase()} example. This resets the active trip.`;
  app.start();
  // Use the guarded workflow silently; announce only the selected final state.
  if(mode!=="Listening"){
   app.choose("library2");app.confirm();app.confirm();app.beginRoute();
   if(app.s.state==="Guiding"){
    if(mode==="Paused")app.cameraFail("blocked");
    if(mode==="Arrived"){for(let i=0;i<16&&app.s.state!=="Arrived";i++){if(app.s.state==="Guiding")app.advance();else if(app.s.pending==="position"){app.confirm();app.resume();}else if(app.s.state==="Paused")app.resume();else break;}}
   }
  }
 }finally{announcementsSuspended=false;}
 render();speakCurrent();
}
function fitPhoneToViewport(){
 const viewportFrame=$("phone-viewport"),stage=viewportFrame?.closest(".phone-stage");
 if(!viewportFrame||!stage||$("page-navigate").hidden)return;
 const viewport=window.visualViewport,viewportHeight=viewport?.height||window.innerHeight;
 if(!Number.isFinite(viewportHeight)||viewportHeight<=0)return;
 const frameRect=viewportFrame.getBoundingClientRect(),stageRect=stage.getBoundingClientRect(),style=getComputedStyle(stage);
 const top=Math.max(12,frameRect.top-(viewport?.offsetTop||0));
 const belowFrame=[...stage.children].slice([...stage.children].indexOf(viewportFrame)+1).reduce((height,element)=>{const css=getComputedStyle(element);return css.display==="none"?height:height+element.getBoundingClientRect().height+(parseFloat(css.marginTop)||0)+(parseFloat(css.marginBottom)||0);},0);
 const stageSpace=stage.clientHeight?stage.clientHeight-Math.max(0,frameRect.top-stageRect.top)-(parseFloat(style.paddingBottom)||0)-belowFrame:Infinity;
 const availableHeight=Math.max(0,Math.min(viewportHeight-top-16,stageSpace));
 const availableWidth=stage.clientWidth?Math.max(0,stage.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)-16):400;
 const scale=String(Math.floor(Math.max(0,Math.min(1,availableHeight/850,availableWidth/400))*1000000)/1000000);
 if(viewportFrame.style.getPropertyValue("--phone-scale")!==scale)viewportFrame.style.setProperty("--phone-scale",scale);
}
function initializePhoneSizing(){
 let queued=false;
 const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;fitPhoneToViewport();});};
 window.addEventListener("resize",schedule);window.addEventListener("orientationchange",schedule);window.addEventListener("load",schedule);
 window.visualViewport?.addEventListener("resize",schedule);
 if("ResizeObserver"in window){const observer=new ResizeObserver(schedule);for(const selector of [".topbar",".phone-caption",".nav-grid"]){const element=document.querySelector(selector);if(element)observer.observe(element);}}
 fitPhoneToViewport();
}

function renderProgress(){const s=app.s,steps=[...s.travelled,...s.route];$("progress-section").hidden=!steps.length;if(!steps.length)return;$("progress-count").textContent=`${s.travelled.length} of ${steps.length} segments completed`;$("progress-bar").style.width=`${s.travelled.length/steps.length*100}%`;$("step-list").innerHTML=steps.map((e,i)=>`<li class="${i===s.travelled.length?"current":""}"><span class="step-n">${i<s.travelled.length?"✓":i+1}</span><span>${esc(label(e.to))}${e.floorChange?e.stairs?" · Stairs":" · Elevator":""}</span></li>`).join("");}
function renderEvents(){$("event-list").innerHTML=app.s.events.slice(0,10).map(e=>`<li><time>${String(Math.floor(e.at/60)).padStart(2,"0")}:${String(e.at%60).padStart(2,"0")}</time><span><b>${esc(e.state)}.</b> ${esc(e.text)}</span></li>`).join("");}
function drawMap(){
 const s=app.s,svg=$("floor-map"),route=new Set([...s.route,...s.preview].map(e=>e.id)),done=new Set(s.travelled.map(e=>e.id));
 let out=`<title>Demo building floor map</title><desc>Two fictional floors. Selected routes are green. Closed links are red. Position and camera observations are fixtures.</desc><defs><pattern id="grid-dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#dce7df"/></pattern></defs><rect width="960" height="440" fill="url(#grid-dots)"/><text x="28" y="34" fill="#536760" font-size="18" font-family="Segoe UI,Arial" font-weight="650" letter-spacing="1.4">FLOOR 1</text><text x="524" y="34" fill="#536760" font-size="18" font-family="Segoe UI,Arial" font-weight="650" letter-spacing="1.4">FLOOR 2</text>`;
 out+=`<g fill="#fff" stroke="#c6d7cb" stroke-width="2"><rect x="26" y="64" width="422" height="312" rx="14"/><rect x="520" y="64" width="414" height="312" rx="14"/></g><g fill="#edf4ed" stroke="#d6e2d8" stroke-width="1.5"><path d="M38 77h124v101H38Z"/><rect x="217" y="78" width="86" height="99" rx="4"/><rect x="350" y="78" width="80" height="100" rx="4"/><rect x="39" y="252" width="123" height="109" rx="4"/><rect x="217" y="251" width="160" height="43" rx="4"/><rect x="590" y="78" width="325" height="40" rx="4"/><rect x="590" y="178" width="325" height="183" rx="6"/><rect x="534" y="78" width="13" height="200" rx="3"/></g><g fill="#7b8f80" font-size="21" font-family="Segoe UI,Arial" text-anchor="middle"><text x="98" y="125">Reception</text><text x="99" y="307">Lounge</text><text x="260" y="128">Study area</text><text x="752" y="266" font-size="25" fill="#6c8572">Library</text><text x="752" y="288">Reading & collections</text></g><g fill="none" stroke="#dce6df" stroke-width="25" stroke-linecap="round" stroke-linejoin="round"><path d="M66 220H330V110H405V320H190V100"/><path d="M560 320V145H810"/></g>`;
 for(const e of EDGES){if(e.id==="e9")continue;const pts=points(e);let d=e.id==="e5"?`M190 220Q480 -3 810 145`:"M"+pts.map(p=>p.join(" ")).join("L");let color=route.has(e.id)?"#246c55":done.has(e.id)?"#90b697":"#bdcdc1";const blocked=s.blocked.has(e.id);if(blocked)color="#a3312f";
  out+=`<path d="${d}" fill="none" stroke="${color}" stroke-width="${route.has(e.id)?8:blocked?7:4}" stroke-linejoin="round" stroke-linecap="round" ${e.floorChange?`stroke-dasharray="${blocked?"6 6":e.stairs?"3 9":"5 9"}"`:blocked?'stroke-dasharray="7 7"':""}/>`;
  if(blocked){const p=e.id==="e5"?[475,84]:[(pts[0][0]+pts[1][0])/2,(pts[0][1]+pts[1][1])/2];out+=`<g><circle cx="${p[0]}" cy="${p[1]}" r="12" fill="#a3312f" stroke="#fff" stroke-width="2"/><path d="m${p[0]-4} ${p[1]-4} 8 8m-8 0 8-8" stroke="#fff" stroke-width="2"/></g>`;}
 }
 out+=`<g font-family="Segoe UI,Arial" fill="#536760" font-size="16"><rect x="444" y="86" width="71" height="22" rx="7" fill="#f4f7f3" stroke="#d6e1d8"/><text x="479" y="101" text-anchor="middle">Stairs</text><rect x="449" y="306" width="63" height="25" rx="7" fill="#f4f7f3" stroke="#d6e1d8"/><text x="480" y="323" text-anchor="middle">Elevator</text></g>`;
 const labels={lobby:[66,248,"middle","Main lobby"],junction:[190,245,"middle","Junction"],atrium:[325,89,"middle","Atrium"],lift1:[390,349,"middle","Elevator"],lift2:[570,350,"middle","Elevator exit"],library1:[141,88,"middle","Study room"],library2:[815,170,"middle","Library entrance"]};
 for(const [id,p]of Object.entries(PLACES)){const dest=id===s.destination||id===s.candidate;out+=`${dest?`<circle cx="${p.x}" cy="${p.y}" r="15" fill="#fff5c2" stroke="#a47920" stroke-width="2.5"/>`:""}<circle cx="${p.x}" cy="${p.y}" r="6" fill="#fff" stroke="${dest?"#967325":"#6d927b"}" stroke-width="2.5"/>`;const [x,y,anchor,l]=labels[id];out+=`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="#35503f" font-family="Segoe UI,Arial" font-size="21" font-weight="600">${l}</text>`;}
 const p=PLACES[s.location];out+=`<circle cx="${p.x}" cy="${p.y}" r="19" fill="${s.locationFault?"#e4ad54":"#458ccb"}" opacity=".17"/><circle cx="${p.x}" cy="${p.y}" r="9" fill="${s.locationFault?"#946016":"#185d98"}" stroke="#fff" stroke-width="3"/><rect x="${p.x-39}" y="${p.y-40}" width="78" height="25" rx="7" fill="${s.locationFault?"#845817":"#185d98"}"/><text x="${p.x}" y="${p.y-23}" fill="#fff" text-anchor="middle" font-family="Segoe UI,Arial" font-size="15" font-weight="700">${s.locationFault?"Uncertain":"You"}</text>`;
 out+=`<g transform="translate(902 395)" stroke="#667e6c" fill="none" stroke-width="1.5"><path d="M0 9V-9m-4 4 4-4 4 4"/><text x="-4" y="24" fill="#536760" stroke="none" font-family="Segoe UI,Arial" font-size="15">N</text></g><text x="29" y="412" font-family="Segoe UI,Arial" fill="#718375" font-size="16">Illustrative map · Not to scale</text>`;
 svg.innerHTML=out;svg.setAttribute("aria-label",`Fictional two-floor map. ${s.locationFault?"Position is uncertain. Last confirmed place: ":"You are at "}${label(s.location)}.${s.destination?` Destination: ${label(s.destination)}.`:""} ${route.size?`${route.size} selected links.`:"No confirmed route."} ${s.blocked.size} closed links. A text route is available below the map.`);
}
function showPage(next,{focus=true}={}){
 if(!["navigate","saved","preferences"].includes(next))next="navigate";
 if(next==="preferences"&&app.s.state==="Guiding")app.pause();
 page=next;$("page-navigate").hidden=false;$("mobile-navigation").hidden=next!=="navigate";for(const n of ["saved","preferences"])$("page-"+n).hidden=n!==next;
 for(const b of document.querySelectorAll(".navbtn[data-page]")){if(b.dataset.page===next)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");}
 if(next==="preferences")fillPreferences();if(next==="saved")renderSaved();
 if(focus){const target=$("page-"+next);target.setAttribute("tabindex","-1");target.focus({preventScroll:true});}if(location.hash!=="#"+next)history.replaceState(null,"","#"+next);$("phone-scroll").scrollTop=0;
}
function renderSaved(){
 $("saved-content").innerHTML=app.saved.length?`<div class="saved-grid">${app.saved.map(r=>{const route=r.edges.map(edgeById),st=stats(route);return`<article class="saved-card">${icon("bookmark")}<h2>${esc(PLACES[r.destination].name)}</h2><p class="muted small">Main lobby to ${esc(label(r.destination))}</p><p class="small saved-route-summary">${timeLabel(st.time)} · ${st.meters} m · ${st.stairs?"Uses stairs":"Stair-free"}<br>${r.edges.length} approved familiar links</p><div class="button-row"><button type="button" class="primary" data-use-saved="${r.destination}">Plan this trip</button><button type="button" class="secondary" data-forget="${esc(r.id)}">Forget</button></div></article>`;}).join("")}</div><div class="demo-notice saved-route-notice">${icon("shield")}<span>Saved links are rechecked against current closures and accessibility constraints. They never bypass input checks or destination confirmation.</span></div>`:`<div class="empty-state">${icon("bookmark")}<h2>A familiar route starts with one trip.</h2><p>Reach the Library or Atrium, then choose Save this route. Enable suggestions in Preferences to have Navi offer it on your next visit.</p><button type="button" class="primary" data-page="navigate">Plan a trip</button></div>`;
}
const prefIds={ranking:"pref-ranking",avoidStairs:"pref-avoid",units:"pref-units",order:"pref-order",interval:"pref-interval",volume:"pref-volume",routines:"pref-routines",largeText:"pref-large",highContrast:"pref-contrast",plan:"pref-plan",contactConsent:"pref-contact",shareLocation:"pref-sharing"};
function fillPreferences(){for(const [key,id]of Object.entries(prefIds)){const el=$(id);if(el.type==="checkbox")el.checked=app.prefs[key];else el.value=app.prefs[key];}$("volume-value").textContent=`${app.prefs.volume}%`;$("settings-feedback").textContent="";}
function readPreferences(){const p={};for(const [k,id]of Object.entries(prefIds)){const el=$(id);p[k]=el.type==="checkbox"?el.checked:el.value;}return cleanPreferences(p);}
function confirmDialog(title,html,action,text="Confirm and save"){if(app.s.state==="Guiding")app.pause();$("dialog-title").textContent=title;$("dialog-content").innerHTML=html;$("dialog-confirm").textContent=text;$("dialog-stop").hidden=["Ready","Ended"].includes(app.s.state);dialogAction=action;$("confirm-dialog").showModal();}
function reviewPreferences(values=readPreferences(),restoring=false){
 const changes=Object.keys(DEFAULTS).filter(k=>values[k]!==app.prefs[k]);
 if(!changes.length){$("settings-feedback").textContent="Your preferences are already up to date.";return;}
 if(values.contactConsent&&values.plan==="none"){toast("Select a fictional contact plan before authorizing it.");$("pref-plan").focus();return;}
 if(values.shareLocation&&!values.contactConsent){toast("Location sharing needs an authorized help plan. Confirm a plan or clear the sharing choice.");$("pref-contact").focus();return;}
 confirmDialog(restoring?"Restore default preferences?":"Does this sound right?",`<p>Confirm these changes before Navi saves them.</p><ul class="change-list">${changes.map(k=>`<li>${esc(settingValue(k,values[k]))}</li>`).join("")}</ul>`,()=>{app.setPreferences(values);fillPreferences();$("settings-feedback").textContent="Preferences confirmed and saved.";toast("Preferences saved.");},restoring?"Restore defaults":"Confirm and save");
}
function stopAuto(){clearTimeout(autoTimer);autoTimer=null;}
function scheduleAuto(){stopAuto();if(app.s.state!=="Guiding")return;autoTimer=setTimeout(()=>{autoTimer=null;if(app.s.state==="Guiding")app.advance();},app.prefs.interval*1000);}
const actions={start:()=>app.start(),confirm:()=>app.confirm(),"choose-library2":()=>app.choose("library2"),"choose-library1":()=>app.choose("library1"),correction:()=>app.correct(),"begin-route":()=>app.beginRoute(),"decline-saved":()=>app.declineSaved(),pause:()=>app.pause(),resume:()=>app.resume(),repeat:()=>app.repeat(),stop:()=>app.stop(),help:()=>app.contact(),okay:()=>app.resolveCheckIn("okay"),"find-route":()=>app.options(),"save-route":()=>app.saveRoute(),obstacle:()=>app.block($("obstacle-type").value),clear:()=>app.clearClosures(),reset:()=>{app.reset();toast("Trip reset. Confirmed preferences and saved routes are kept.");},"camera-toggle":()=>SafetyPolicy.cameraValid(app.s)?app.cameraFail($("camera-fixture").value):app.restoreCamera(),"camera-fail":()=>app.cameraFail($("camera-fixture").value),"restore-camera":()=>app.restoreCamera(),"passing-frame":()=>app.passingFrame(),"location-toggle":()=>app.s.locationFault?app.restoreLocation():app.locationFail($("location-fixture").value),"location-fail":()=>app.locationFail($("location-fixture").value),"restore-location":()=>app.restoreLocation(),fall:()=>app.beginCheckIn(),timeout:()=>app.s.checkIn?app.resolveCheckIn("timeout"):toast("Start a check-in before simulating a timeout."),"optional-signals":()=>app.optionalSignals(),"close-elevator":()=>app.closeElevator(),shortcut:()=>{toast("Demo-only shortcut event. No phone or headset shortcut support is claimed.");app.start();},"speech-toggle":()=>{if(!app.requireTrip())return;app.s.speechAvailable=!app.s.speechAvailable;app.note(app.s.speechAvailable?"The simulated speech-input adapter is restored. Typed commands and accessible controls remain available.":"Speech input is unavailable. Use the accessible controls or typed commands. Camera and position holds still apply.");$("command-hint").textContent=app.s.speechAvailable?"Voice input is simulated. Commands use the same checks as the buttons.":"Speech input unavailable. Accessible buttons and typed commands are available.";},"cancel-command":()=>app.command("cancel")};
document.addEventListener("click",e=>{
 const b=e.target.closest("button");if(!b||b.disabled)return;
 if(b.dataset.verbal){verbalReply(b.dataset.verbal);return;}
 if(b.dataset.action==="start")enableLocalSpeech();
 if(b.dataset.action){const action=actions[b.dataset.action];if(action)action();return;}
 if(b.dataset.page){showPage(b.dataset.page);return;}
 if(b.dataset.destination){app.choose(b.dataset.destination);return;}
 if(b.dataset.command){app.command(b.dataset.command);return;}
 if(b.dataset.routeIndex!==undefined){app.selectRoute(Number(b.dataset.routeIndex));return;}
 if(b.dataset.useSaved){if(app.isLive()){toast("Stop the current trip before planning a saved trip.");showPage("navigate");return;}showPage("navigate");app.start();app.choose(b.dataset.useSaved);return;}
 if(b.dataset.forget){const id=b.dataset.forget;confirmDialog("Forget this route?","<p>This removes the route and its familiarity contribution from this browser. Your other saved routes are kept.</p>",()=>{app.forgetRoute(id);renderSaved();},"Forget route");return;}
 if(b.dataset.retention){retention.at(Number(b.dataset.retention));renderRetention();}
});
$("command-form").addEventListener("submit",e=>{e.preventDefault();const value=$("command").value;$("command").value="";if(value.trim())verbalReply(value);});
document.addEventListener("change",e=>{
 if(e.target.id==="trip-ranking")app.requestPreference("ranking",e.target.value);
 if(e.target.id==="trip-avoid")app.requestPreference("avoidStairs",e.target.checked);
 if(e.target.id==="delivery-fixture")app.s.delivery=e.target.value;
});
$("preferences-form").addEventListener("submit",e=>{e.preventDefault();reviewPreferences();});$("cancel-preferences").addEventListener("click",()=>{fillPreferences();$("settings-feedback").textContent="Unconfirmed changes cancelled.";});$("restore-preferences").addEventListener("click",()=>reviewPreferences({...DEFAULTS},true));$("pref-volume").addEventListener("input",()=>$("volume-value").textContent=`${$("pref-volume").value}%`);
$("dialog-cancel").addEventListener("click",()=>{$("confirm-dialog").close();dialogAction=null;});$("dialog-confirm").addEventListener("click",()=>{const fn=dialogAction;dialogAction=null;$("confirm-dialog").close();if(fn)fn();});$("confirm-dialog").addEventListener("cancel",()=>dialogAction=null);
$("dialog-stop").addEventListener("click",()=>{dialogAction=null;$("confirm-dialog").close();app.stop();showPage("navigate");});
$("map-zoom-in").addEventListener("click",()=>{$("map-wrap").classList.remove("map-reset");$("map-wrap").classList.add("map-enlarged");toast("Map enlarged. Scroll within the map, or use the text route below it.");});$("map-zoom-out").addEventListener("click",()=>{$("map-wrap").classList.remove("map-enlarged");$("map-wrap").classList.add("map-reset");});
$("speech").addEventListener("change",()=>{
 if(!$("speech").checked){speech.enabled=false;speech.cancel();app.deferCheckIn=false;$("speech-status").textContent="Audio is off. All guidance and replies remain available as text.";app.armCheckIn();return;}
 enableLocalSpeech();if(speech.enabled)speakCurrent({forceMode:true});
});
$("replay-audio").addEventListener("click",()=>{enableLocalSpeech();speakCurrent();});
if("speechSynthesis"in window)window.speechSynthesis.addEventListener("voiceschanged",()=>{if($("speech").checked&&speech.enabled)enableLocalSpeech();});
function renderRetention(){const item=retention.item;$("retention-status").textContent=item?`At ${retention.minute} minutes: fictional-visual-01 retained for the authorized demonstration. Automatic expiry: minute 60. No image bytes exist.`:`At ${retention.minute} minutes: no item is retained. ${retention.consent?"Expiry deletes all example copies at minute 60.":"Capture is not authorized."}`;}
$("fixture-add").addEventListener("click",()=>{retention.consent=$("fixture-consent").checked;if(!retention.capture()){$("retention-status").textContent="Capture refused. Purpose-specific consent is required.";return;}renderRetention();});$("fixture-revoke").addEventListener("click",()=>{retention.revoke();$("fixture-consent").checked=false;renderRetention();});$("fixture-consent").addEventListener("change",()=>{if(!$("fixture-consent").checked){retention.revoke();renderRetention();}});
let motionOn=false,freeAt=0,lastMotion=0;
function onMotion(e){if(!motionOn||!app.isLive())return;const a=e.accelerationIncludingGravity;if(!a||![a.x,a.y,a.z].every(Number.isFinite))return;const mag=Math.hypot(a.x,a.y,a.z),now=Date.now();if(now-lastMotion>1000){$("motion-status").textContent=`Motion observations received: ${mag.toFixed(1)} m/s². This experimental trigger does not diagnose a fall.`;lastMotion=now;}if(mag<3){if(!freeAt)freeAt=now;}else if(freeAt){const age=now-freeAt;if(mag>25&&age>80&&age<1500){freeAt=0;app.beginCheckIn();}else if(age>=1500)freeAt=0;}}
$("motion-toggle").addEventListener("click",async()=>{
 if(motionOn){motionOn=false;window.removeEventListener("devicemotion",onMotion);$("motion-toggle").textContent="Enable phone motion experiment";$("motion-status").textContent="Motion experiment off. Simulated Fall check-in and manual Help remain available.";return;}
 try{if(!window.isSecureContext||!("DeviceMotionEvent"in window))throw Error("unavailable");if(typeof DeviceMotionEvent.requestPermission==="function"&&(await DeviceMotionEvent.requestPermission())!=="granted")throw Error("denied");motionOn=true;window.addEventListener("devicemotion",onMotion);$("motion-toggle").textContent="Disable phone motion experiment";$("motion-status").textContent="Motion listener enabled; waiting for observations. No device support or fall-detection accuracy has been verified.";}catch{$("motion-status").textContent="Motion access is unavailable or denied. Use the Fall check-in button or manual Help.";}
});
window.addEventListener("hashchange",()=>showPage(location.hash.slice(1)));
setInterval(()=>app.tick(),250);window.addEventListener("beforeunload",()=>{speech.cancel();stopAuto();app.cancelTimers();});
globalThis.NaviDemo.verbalReply=verbalReply;globalThis.NaviDemo.previewMode=previewMode;
$("phone-scroll").append($("page-saved"),$("page-preferences"));
render();fillPreferences();showPage(["navigate","saved","preferences"].includes(location.hash.slice(1))?location.hash.slice(1):"navigate",{focus:false});
initializePhoneSizing();
})();
