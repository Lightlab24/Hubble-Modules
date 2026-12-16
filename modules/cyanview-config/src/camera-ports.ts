/**
 * The port a controller loads with each camera model, read from RIO 33-156 (Dec 16, 2026) by putting every model it offers
 * on a test camera. A controller lists no port beside a model, so without this the sheet couldn't say one until the camera
 * was sent. A model that isn't here has none: it is on a serial line, USB or SDI. Two with a dot are two ports.
 */
const ports: Record<string, string[]> = {
  '22': ['Sony - Burano', 'Sony - Alpha-IP', 'Sony - FX6', 'Sony - Z200', 'Sony - NX800'],
  '23': ['RoboSHOT - 20/40 UHD'],
  '80': ['Proton - PROTON CAM/IP', 'Proton - PROTON 4K/IP', 'Proton - PROTON 2K Zoom/IP',
    'Proton - PROTON 4K Zoom/IP', 'Proton - PROTON HFR/IP', 'Panasonic - AW-HE40', 'Panasonic - AW-HE42',
    'Panasonic - AW-HE50', 'Panasonic - AW-HE60', 'Panasonic - AW-HE70', 'Panasonic - AW-UE70',
    'Panasonic - AW-UE100', 'Panasonic - AW-HE120', 'Panasonic - AW-HE130', 'Panasonic - AW-UE150',
    'Panasonic - AW-UE160', 'Panasonic - AW-UB10', 'Panasonic - AW-UB50', 'Panasonic - AK-UB300',
    'Panasonic - DC-BGH1/BS1H', 'Sony - Venice-IP', 'Fujifilm - Eterna', 'Sony - CBM', 'Blackmagic - IP',
    'JVC - Camcorder', 'Canon - C300', 'Canon - C50', 'Canon - C70', 'Canon - C80', 'Canon - C400',
    'Canon - CR-N300', 'Canon - CR-X300', 'Canon - CR-N500', 'Canon - CR-N350', 'Canon - CR-N400', 'Canon - CR-N700',
    'Canon - XF605'],
  '81': ['Z CAM - P2'],
  '970': ['Antelope - Nucleus'],
  '2101': ['Bradley - Camball/IP'],
  '4003': ['GrassValley - LDX series', 'GrassValley - LDX135', 'GrassValley - LDK series'],
  '4444': ['Blackmagic - Camera App'],
  '5055': ['ARRI - CAP', 'ARRI - Multicam'],
  '5678': ['VHD - Generic'],
  '6262': ['DJI - Cosmostreamer'],
  '7115': ['VisionResearch - PH'],
  '7447': ['Cyan - PhoneApp', 'Mavis - Mavis Camera', 'Muybridge - Horizon'],
  '7700': ['Sony - CNS-Bridge', 'Sony - CNS-MCS'],
  '7700.80': ['Sony - FX9', 'Sony - FR7', 'Sony - BRC-AM7'],
  '7700.9998': ['RED - Broadcast'],
  '9001': ['DreamChip - AtomOne SSM500/IP'],
  '9998': ['RED - Komodo', 'RED - V-Raptor'],
  '10001': ['CameraCorps - Qx', 'KOKUSAI DENKI - DK series', 'KOKUSAI DENKI - SK HD series',
    'KOKUSAI DENKI - SK UHD series', 'KOKUSAI DENKI - DK-H700'],
  '22369': ['Cyan - Generic'],
  '49152': ['Panasonic - AK-UBX100', 'Panasonic - Varicam', 'Panasonic - AU-EVA1', 'Panasonic - AG-DVX200',
    'Panasonic - AJ-PX270', 'Panasonic - AJ-PX380', 'Panasonic - AJ-PX800', 'Panasonic - AJ-PX5000/AJ-PX5100',
    'Panasonic - AG-CX350/AJ-CX4000', 'Panasonic - Studio'],
  '52381': ['Marshall - CV355-30X', 'Marshall - CV370', 'Marshall - CV374', 'Marshall - CV420-30X',
    'Marshall - CV570', 'Marshall - CV574', 'Marshall - CV605', 'Marshall - CV630', 'Marshall - CV730',
    'Aida - Gen3G-IPC-200', 'Aida - PTZ X12', 'Aida - HD NDI 200', 'BirdDog - P100', 'BirdDog - P200',
    'BirdDog - P400', 'BirdDog - P4K', 'Bolin - R9-420N', 'BirdDog - X1', 'BirdDog - X4', 'BirdDog - X5',
    'Sony - BRC-X1000', 'Sony - BRC-X400', 'Sony - BRC-H800', 'Sony - BRC-H900', 'Lumens - VC-A series',
    'Lumens - VC-A71', 'Lumens - VC-BC 601', 'Lumens - VC-BC 701', 'ROSS - PIVOTCam'],
};
const plain = (model: unknown) => String(model ?? '').toLowerCase().replace(/^sony\s*-\s*/, '').replace(/[^a-z0-9<.]/g, '');
const byModel = new Map(Object.entries(ports).flatMap(([port, models]) => models.map(model => [plain(model), port] as const)));
/** The port a controller gives a camera of this model, or '' where it has none. */
export const modelPort = (model: unknown) => byModel.get(plain(model)) ?? '';
