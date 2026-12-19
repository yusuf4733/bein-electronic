// Explanatory design notes for the older board, keyed by its manifest.
const families={
  Main_MCU_IC:["Integrated circuit","Processes signals or controls board peripherals. Copper beneath the package carries heat away.","Inspect lead alignment after reflow. Radiography can reveal voids beneath hidden pads.","Short paths to nearby bypass capacitors limit supply noise."],
  Quartz_Crystal:["Quartz crystal","Sets the timing reference. Temperature changes shift the resonant frequency.","Check the termination fillets after reflow and measure oscillator start-up.","Short traces reduce stray capacitance at the oscillator pins."],
  Shielded_Power_Inductor:["Shielded power inductor","Stores energy between switching cycles. Winding resistance generates heat under load.","Inspect the hidden terminations after reflow and check for excessive temperature rise.","A shielded core reduces magnetic coupling into nearby traces."],
  Electrolytic_Capacitor:["Bulk capacitor","Supplies transient current. Ripple current heats the capacitor through its series resistance.","Use optical inspection to check polarity and solder joints.","Local charge storage limits voltage dips when the load changes."],
  Connectors:["Board connector","Carries power or data off the board. Contact resistance creates local heating.","Check pin alignment and solder coverage, then verify continuity.","The mating face needs clearance for insertion and cable strain relief."],
  Diode_MOSFET_SOT23:["Discrete semiconductor","Steers or switches current. The copper lands spread junction heat.","Check orientation and lead wetting by AOI after reflow.","Compact placement keeps switching loops short."],
  SMD_Status_LED:["Status LED","Converts drive current into a visible signal. Excess current raises junction temperature.","Inspect polarity after reflow and check light output under drive.","An exposed indicator makes board state visible during bring-up."],
  MLCC_Capacitor:["Multilayer ceramic capacitor","Stores charge locally and shunts high-frequency noise. Ripple losses add heat.","AOI checks both end caps for uneven wetting or tombstoning after reflow.","Short connections reduce parasitic inductance."],
  SMD_Resistor:["Chip resistor","Sets a current or bias point. Power dissipation rises with the square of current.","Inspect both fillets after reflow and verify resistance at the test points.","Balanced lands help both ends wet together during reflow."],
  ENIG_Test_Points:["Test point","Provides probe access to a circuit node. A clean contact limits local resistance.","Check the exposed finish and probe continuity.","Probe clearance makes repeatable fixture contact possible."]
};
export function classCodeFor(item={}){
  if(item.classCode)return item.classCode;
  const src=item.nodeName||item.node_name||item.ref||item.designator||"";
  const m=/^(?:CMP_)?(LED|CP|FB|TP|R)(?=\d|_|$)/i.exec(src);
  return m?m[1].toUpperCase():null;
}
export function inspect(item,classTemplates={}){
  const code=classCodeFor(item);
  const tpl=code?classTemplates?.[code]:null;
  const [title,note,check,why]=families[item.family]||["Board component","Board interface","Inspect placement and joint wetting.","Maintain clearance around the footprint."];
  const ref=item.ref||item.designator||item.nodeName?.replace(/^CMP_/,"")||item.node_name||"CMP";
  return {
    ref,
    pkg:item.pkg||item.package||tpl?.pkg||item.category||tpl?.category||"SMD Component",
    title:item.title||item.mpn||item.partNumber||item.label||(tpl?`${tpl.category} (${ref})`:title),
    note:item.note||item.role||tpl?.note||note,
    check:item.check||item.inspection||item.assembly||tpl?.check||check,
    why:item.why||item.design||item.rationale||tpl?.why||why
  };
}
