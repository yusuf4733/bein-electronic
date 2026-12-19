/**
 * BEIN Electronic v8 — Unified Native North American Engineering Content & Cohesive v8 Assets.
 * Zero blurry legacy images, zero buzzwords, zero fabricated specs, 100% BEIN Electronic hardware.
 */

export const DISCIPLINES_SIX = [
  {
    id: "pcb-assembly",
    num: "01",
    name: "PCB Assembly",
    target: "#workbench",
    img: "./varliklar_v8/assets/disc_v8_01_smt.webp",
    alt: "Precision surface-mount placement on a matte-black multilayer circuit board",
    summary:
      "Surface-mount, through-hole, mixed-technology, and flex assembly for quick-turn prototypes and repeat production in North York.",
    scope: "SMT & PTH · Mixed & Flex · Sourcing · Reflow",
  },
  {
    id: "engineering-designs",
    num: "02",
    name: "Engineering Design",
    target: "#workbench",
    img: "./varliklar_v8/assets/disc_v8_02_design.webp",
    alt: "BE-CC-01-A3 matte-black routing PCB with isolated relay banks and dual switching supplies",
    summary:
      "Schematic capture, multilayer layout, and mechanical enclosure engineering backed by ten years of industrial hardware design.",
    scope: "Schematics · Multilayer Layout · Mechanical CAD",
  },
  {
    id: "reverse-engineering",
    num: "03",
    name: "Reverse Engineering",
    target: "#quality",
    img: "./varliklar_v8/assets/disc_v9_03_recovery.webp",
    alt: "10-layer emerald-ENIG multilayer aerospace carrier board with fine-pitch QFP, aluminum heatsink, and gold differential traces",
    summary:
      "Legacy board recovery and obsolescence redesign delivering complete, customer-owned schematics and production files.",
    scope: "Circuit Recovery · Redesign · Customer-Owned Files",
  },
  {
    id: "firmware-development",
    num: "04",
    name: "Firmware Development",
    target: "#code-film",
    img: "./varliklar_v8/assets/disc_v8_04_firmware.webp",
    alt: "Mixed-signal oscilloscope verifying live digital and analog bus waveforms on BE-CC-01-A3",
    summary:
      "Bare-metal and RTOS firmware tailored to your hardware, starting with price-performance microcontroller selection before bring-up.",
    scope: "MCU Selection · Board Bring-Up · Real-Time Control",
  },
  {
    id: "software-development",
    num: "05",
    name: "Software & Control",
    target: "#avionics",
    img: "./varliklar_v8/assets/disc_v9_05_software.webp",
    alt: "Heavy carbon-aluminum quad-rotor UAV with open canopy revealing integrated flight-control stack and EO/IR gimbal",
    summary:
      "Dedicated desktop and mini-computer control interfaces to configure, log, and operate connected embedded hardware.",
    scope: "Desktop & Mini-PC UI · Telemetry · Peripheral Control",
  },
  {
    id: "box-build",
    num: "06",
    name: "Box Build Assembly",
    target: "#box-build",
    img: "./varliklar_v8/assets/disc_v9_06_boxbuild.webp",
    alt: "Exploded rugged finned carbon-aluminum dual-board CNC controller enclosure with live diagnostic panel and wire harness",
    summary:
      "Complete electromechanical integration from your BOM, CAD, or sample unit—covering harnesses, firmware loading, testing, and packaging.",
    scope: "CNC Enclosures · Wire Harnesses · Final Integration",
  },
];

export const BOX_LAYER_SPECS = [
  { id: "layer_lid", label: "CNC Top Lid", factor: 1.72 },
  { id: "layer_lightpipe_gasket", label: "LED Light-Pipe & Gasket", factor: 1.18 },
  { id: "layer_harness", label: "Internal XH4 Harness", factor: 0.76 },
  { id: "layer_pcb_bein", label: "BE-CC-01-A3 Routing PCB", factor: 0.36 },
  { id: "layer_cnc_base", label: "5-Axis CNC Base", factor: 0.0 },
];

export const QUALITY_STAGES = [
  {
    id: "reflow",
    num: "01",
    name: "Reflow Soldering",
    method: "Thermal Profiling",
    checkpoint: "Void-free wetting across fine-pitch SMD and power pads",
    desc: "Multi-zone convection profiles matched to board mass and lead-free alloys for consistent, repeatable solder joints.",
    img: "./varliklar_v8/assets/qual_v9_01_reflow.webp",
    alt: "Low-angle macro of reflowed fine-pitch QFP, 0402 passives, and gold ENIG pads on a 10-layer industrial carrier PCB",
  },
  {
    id: "aoi",
    num: "02",
    name: "Optical Inspection (AOI)",
    method: "Placement & Polarity",
    checkpoint: "Component presence, polarity marks, and fillet geometry",
    desc: "High-resolution orthographic camera inspection confirming component orientation, silkscreen registration, and solder fillets across every board.",
    img: "./varliklar_v8/assets/qual_v9_02_aoi.webp",
    alt: "Optical vision head inspecting 64-pin QFP alignment, polarity marks, and solder fillet geometry on a 10-layer ENIG board",
  },
  {
    id: "hidden-joints",
    num: "03",
    name: "Hidden-Joint Verification",
    method: "QFN, BGA & Power Pads",
    checkpoint: "Concealed terminations under inductors and leadless ICs",
    desc: "Sub-surface verification of solder coverage beneath leadless ICs, shielded power inductors, and high-current thermal ground pours.",
    img: "./varliklar_v8/assets/qual_v9_03_xray.webp",
    alt: "Clinical monochrome X-ray radiograph revealing concealed BGA solder-ball arrays, QFN thermal pads, and inner copper vias",
  },
  {
    id: "ict",
    num: "04",
    name: "Electrical Probing (ICT)",
    method: "Rail & Continuity Check",
    checkpoint: "Power rail impedance, isolation slots, and net continuity",
    desc: "Direct bench probing across test points and switching rails to detect opens, shorts, or value drift before initial power-up.",
    img: "./varliklar_v8/assets/qual_v9_04_ict.webp",
    alt: "4K mixed-signal oscilloscope probing power rails and digital buses on a 10-layer ENIG industrial carrier board",
  },
  {
    id: "functional",
    num: "05",
    name: "Functional Sign-Off",
    method: "Powered Bring-Up",
    checkpoint: "Firmware execution, relay switching, and box-build checkout",
    desc: "Powered firmware bring-up, bus telemetry verification, and complete enclosure harness testing prior to customer packaging.",
    img: "./varliklar_v8/assets/qual_v9_05_functional.webp",
    alt: "Powered-on rugged finned CNC aluminum dual-board enclosure completing functional bring-up and live bargraph checkout",
  },
];
