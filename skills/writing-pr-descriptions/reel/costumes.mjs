import { gridMesh } from './portrait.mjs';

// Authored cross-sections in rig space: height, half-width, front and back depth.
// Pieces meet at the same neck, shoulder, hip and ankle anchors across outfits.
const cages = {
  blazer: [
    [-.09,0,0,0],[-.085,.244,.165,.158],[-.056,.248,.168,.16],[.18,.216,.16,.148],
    [.32,.224,.176,.151],[.46,.26,.188,.163],[.54,.294,.152,.149],[.59,.25,.122,.128],
    [.636,.112,.094,.104],[.64,0,0,0]
  ],
  pullover: [
    [-.025,0,0,0],[-.02,.213,.156,.16],[.025,.214,.156,.16],[.04,.244,.18,.172],
    [.083,.248,.19,.18],[.12,.239,.185,.175],[.16,.246,.192,.175],[.37,.252,.202,.17],
    [.5,.277,.174,.155],[.562,.269,.144,.145],[.623,.13,.103,.114],[.64,0,0,0]
  ],
  field: [
    [-.052,0,0,0],[-.05,.256,.182,.172],[-.018,.257,.185,.175],[.012,.248,.179,.171],
    [.08,.252,.182,.172],[.29,.241,.174,.16],[.47,.27,.198,.171],[.55,.284,.16,.15],
    [.586,.25,.134,.14],[.62,.126,.108,.11],[.636,0,0,0]
  ],
  shirt: [
    [-.02,0,0,0],[0,.205,.145,.143],[.07,.214,.158,.153],[.098,.226,.17,.159],
    [.125,.215,.165,.154],[.2,.22,.163,.15],[.385,.249,.182,.161],[.5,.256,.168,.15],
    [.56,.255,.133,.138],[.61,.167,.109,.115],[.638,.094,.083,.096],[.64,0,0,0]
  ],
  shoe: [
    [-.044,0,0,0],[-.043,.078,.193,.08],[-.022,.08,.194,.083],[-.012,.08,.186,.081],
    [.014,.073,.17,.076],[.035,.071,.116,.074],[.062,.066,.066,.068],[.068,0,0,0]
  ]
};

export const costumes = ['blazer', 'pullover', 'field', 'shirt'];

// Original ensemble templates. Leave colour choices to the reel's casting seed.
export const performers = {
  vale: { costume: 'blazer', portrait: 'angular', build: 'slim', hairStyle: 'bun', glasses: true },
  moss: { costume: 'pullover', portrait: 'broad', build: 'round', hairStyle: 'curly', scarf: true },
  kit: { costume: 'field', portrait: 'square', build: 'regular', hairStyle: 'crop', satchel: true },
  pip: { costume: 'shirt', portrait: 'heart', build: 'slim', hairStyle: 'short', braces: true, tie: '#732d34' }
};

// A panel is a sequence of [height, left, right] cuts on the front of a
// garment. Split at each underlying cross-section so the cloth cannot poke through.
const panels = {
  blazer: {
    lining: [[[.265,0,0],[.55,-.095,.095],[.616,-.073,.073]]],
    trim: [[[.249,0,0],[.435,.048,.155],[.49,.071,.128],[.498,.074,.167],[.59,.076,.116],[.62,.066,.078]]],
    welt: [[[.374,.105,.192],[.393,.105,.192]]]
  },
  pullover: {
    trim: [[[.435,0,0],[.57,.059,.102],[.602,.075,.1]]],
    lining: [[[.488,0,0],[.58,-.064,.064],[.61,-.071,.071]]]
  },
  field: {
    lining: [[[.23,.055,.185],[.255,.045,.199],[.39,.045,.199]]],
    trim: [[[.343,.12,.12],[.37,.042,.201],[.409,.042,.201]]],
    welt: [[[-.038,-.012,.012],[.606,-.012,.012]]]
  },
  shirt: {
    trim: [[[.452,.09,.09],[.53,.02,.119],[.605,.058,.1],[.619,.057,.073]]],
    lining: [[[.038,-.015,.015],[.589,-.015,.015]]]
  }
};
const tie = [[[.157,0,0],[.195,-.035,.035],[.51,-.018,.018],[.54,-.035,.035],[.567,-.027,.027]]];
const extras = {
  tie,
  braces: [[[.015,.118,.156],[.235,.13,.168],[.48,.144,.182],[.569,.148,.185],[.604,.126,.16]]],
  satchel: [[[.012,-.195,-.13],[.19,-.102,-.037],[.4,.026,.091],[.56,.13,.195],[.595,.14,.185]]],
  scarf: [[[.21,-.083,.021],[.235,-.101,.021],[.38,-.076,.034],[.525,-.047,.061],[.59,-.079,.078]]]
};

// Keep tailoring and its applied panels on the same curved ribcage.
function contour(x, y, z) {
  const bell = u => Math.exp(-u*u);
  const side = Math.abs(x), h = y + .012*x;
  const spine = .018*bell((h-.19)/.13) - .022*bell((h-.46)/.14) + .011*bell((h-.65)/.06);
  const crest = .012*bell((side-.17)/.068)*bell((h-.058)/.042);
  const clavicle = .011*bell((h-.559-.095*side)/.019)*bell((side-.116)/.094);
  const scapula = .016*bell((side-.126)/.07)*bell((h-.454)/.089);
  return z + spine + (z > 0 ? clavicle + crest : .008*bell(x/.03) - scapula - crest);
}

function sectionsFor(cage) {
  const sections = [cage[0]];
  for (const row of cage.slice(1)) {
    const prev = sections.at(-1);
    const count = Math.ceil((row[0]-prev[0])/.016);
    for (let i=1; i<count; i++) sections.push(row.map((v,k) => prev[k] + (v-prev[k])*i/count));
    sections.push(row);
  }
  return sections;
}
const tailored = Object.fromEntries(costumes.map(name => [name, sectionsFor(cages[name])]));

function front(cage, x, y) {
  const i = cage.findIndex(r => r[0] >= y), a = cage[i-1], b = cage[i];
  const t = (y-a[0]) / (b[0]-a[0]);
  const depth = ([,w,d]) => {
    const u = Math.min(1, Math.abs(x) / w);
    return d * Math.sqrt(1-u*u) * (1 + .34*u*u);
  };
  return contour(x, y, (1-t) * depth(a) + t * depth(b));
}

export function costumeMesh({ costume, panel, simple }) {
  const cage = simple || costume === 'shoe' ? cages[costume] : tailored[costume];
  if (!panel) {
    const cols = simple ? 12 : 40;
    return gridMesh(cols, cage.length-1, (i, j) => {
      const [y,w,f,b] = cage[j], a = i * 2 * Math.PI / cols;
      const x = Math.sin(a), z = Math.cos(a);
      const depth = (z > 0 ? f : b) * z * (1 + .34*x*x);
      return [x*w, y, costume === 'shoe' ? depth : contour(x*w, y, depth)];
    }, true);
  }
  const positions = [], normals = [];
  const paths = extras[panel] || panels[costume][panel];
  const lift = { lining: .004, trim: .009, welt: .008, tie: .014, braces: .012, satchel: .018, scarf: .021 }[panel];
  for (const path of paths) {
    const paired = path.every(([,l]) => l >= 0) && panel !== 'welt';
    for (const side of paired ? [-1,1] : [1]) {
      let prev;
      const row = (y, l, r) => {
        const points = [];
        for (let i = 0; i <= 8; i++) {
          const x = side * (l + (r-l)*i/8);
          const z = front(cage, x, y) + lift;
          const nx = front(cage, x-.001, y) - front(cage, x+.001, y);
          const ny = front(cage, x, y-.001) - front(cage, x, y+.001);
          const len = Math.hypot(nx,ny,.002);
          points.push([[x,y,z], [nx/len,ny/len,.002/len]]);
        }
        if (side < 0) points.reverse();
        if (prev) for (let i = 0; i < 8; i++) {
          for (const [p,n] of [prev[i],prev[i+1],points[i],points[i],prev[i+1],points[i+1]]) {
            positions.push(...p);
            normals.push(...n);
          }
        }
        prev = points;
      };
      row(...path[0]);
      for (let i = 1; i < path.length; i++) {
        const [y,l,r] = path[i-1], [end,left,right] = path[i];
        for (const [h] of cage) if (y < h && h < end) {
          const t = (h-y)/(end-y);
          row(h, l+(left-l)*t, r+(right-r)*t);
        }
        row(end,left,right);
      }
    }
  }
  return { positions, normals };
}

export function dressTorso(b, hips, k, wide, shade) {
  const { costume, outfit, simple } = k, size = [wide, 1, .8 + .2 * wide];
  const piece = (colour, panel) => b.part(hips, 'costume', k.outfitMaterial || 'cloth', colour,
    undefined, size, undefined, 0, { costume, panel, simple });
  piece(outfit);
  if (!simple && !k.robe && !k.outfitMaterial) {
    const colours = {
      lining: costume === 'field' ? shade(outfit,.83) : costume === 'shirt' ? shade(outfit,.91) : '#eee9dc',
      trim: shade(outfit, costume === 'shirt' ? 1.16 : .69),
      welt: costume === 'field' ? '#302f32' : '#e0d9cd'
    };
    for (const panel of Object.keys(panels[costume])) piece(colours[panel], panel);
  }
  if (k.tie) piece(k.tie, 'tie');
  if (k.braces) piece('#3c3230', 'braces');
  if (k.satchel) {
    piece('#663c27', 'satchel');
    b.part(hips, 'box', 'matte', '#77442f', [-.21*wide,.013,.143], [.207,.173,.092], [0,-.28,-.09]);
    b.part(hips, 'box', 'matte', '#a86843', [-.221*wide,.051,.19], [.21,.082,.018], [0,-.28,-.09]);
  }
  if (k.scarf) {
    const colour = typeof k.scarf === 'string' ? k.scarf : '#b64932';
    piece(colour, 'scarf');
    b.part(hips, 'lathe', 'cloth', colour, [0,.574,0], [wide,1,1], undefined, 0,
      [[.096,0],[.161,.004],[.173,.03],[.16,.042],[.167,.051],[.153,.072],[.096,.069],[.096,0]]);
  }
}
