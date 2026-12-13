import * as T from 'three'
import { bamboo, garden } from './garden'
import { random } from './ink'

const vertexShader = `
varying vec2 plane;
void main(){
  plane=position.xy;
  gl_Position=vec4(plane,1.,1.);
}`
const fragmentShader = `
uniform float time;
uniform vec2 slope;
uniform float tilt;
uniform sampler2D hills;
uniform sampler2D reflection;
varying vec2 plane;
float hash(vec2 p){
  vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
             mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
void main(){
  vec2 xy=plane*slope;
  vec2 ray=vec2(xy.x*sqrt(1.+tilt*tilt),xy.y-tilt)/(1.+tilt*xy.y);
  vec2 st=vec2(.5, .0801)+ray*vec2(.61,1.22);
  vec3 col=texture2D(hills,st).rgb;
  if(ray.y<0.){
    float depth=-ray.y;
    vec2 p=vec2(ray.x,1.)*vec2(9.,76.)/(.13+depth*2.);
    float t=time*.34;
    float wave=noise(p+vec2(t,t*.72))-.5;
    wave+=.45*(noise(p*2.56-vec2(t,1.25*t))-.5);
    float ripples=sin(p.y*.7+wave*3.5+t)*.004+wave*.032;
    vec2 mirror=vec2(st.x,.0801+depth*1.22+ripples);
    vec3 sky=texture2D(hills,mirror).rgb;
    vec4 island=texture2D(reflection,plane*.5+.5+vec2(wave*.008,ripples*.85));
    vec3 water=mix(vec3(.69,.81,.745),vec3(.095,.37,.345),smoothstep(0.,.43,depth));
    water=mix(water,sky,.36);
    water=mix(water,sqrt(max(island.rgb,vec3(0.))),.46*island.a);
    water+=wave*.085;
    float light=exp(-abs(ray.x+.139)*23.);
    water+=vec3(1.,.80,.42)*light*(.09+smoothstep(.08,.53,wave)*.65);
    water+=smoothstep(.435,.61,wave)*.22;
    col=mix(col,water,smoothstep(0.,.008,depth));
  }
  gl_FragColor=vec4(col,1.);
}`

export function createLake(canvas: HTMLCanvasElement, [scenery, paving]: CanvasImageSource[]) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'low-power',
  })
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(36, 1, 0.08, 85)
  const sun = new T.DirectionalLight(0xffe4bb, 2.06)
  sun.position.set(-6, 9, 3)
  scene.add(sun, new T.HemisphereLight(0xfffaeb, 0xb8d6cf, 1.82))
  renderer.setClearColor(0x000000, 0)
  const reflection = new T.WebGLRenderTarget(640, 384)
  const sky = new T.Texture(scenery)
  sky.needsUpdate = true
  const uniforms = {
    hills: { value: sky },
    reflection: { value: reflection.texture },
    time: { value: 0 },
    tilt: { value: 0 },
    slope: { value: new T.Vector2() },
  }
  const skyMesh = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    }),
  )
  skyMesh.renderOrder = -10
  skyMesh.frustumCulled = false
  const floor = new T.Texture(paving)
  floor.needsUpdate = true
  floor.colorSpace = T.SRGBColorSpace
  floor.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4)
  const platform = new T.Mesh(new T.CircleGeometry(2.22, 128), new T.MeshBasicMaterial({ map: floor }))
  platform.rotation.x = -Math.PI / 2
  const shore = garden(true)
  const deck = garden(false)
  const left = bamboo(-1),
    right = bamboo(1)
  const world = new T.Group()
  world.add(skyMesh, deck, platform, left, right)
  scene.add(shore, world)
  // Metres, Y up. Pose assets will stand on the surface, facing the camera (+Z).
  const anchor = new T.Group()
  anchor.name = 'practice-origin'
  world.add(anchor)

  const rand = random(711)
  const leaves = Array.from({ length: 17 }, () => ({
    phase: rand() * Math.PI * 2,
    x: (rand() > 0.5 ? 1 : -1) * (0.31 + rand() * 0.67),
    drift: rand() * 0.1,
    speed: 0.05 + rand() * 0.055,
    size: 0.009 + rand() * 0.019,
    depth: 3.8 + rand() * 5,
  }))
  const petal = new T.OctahedronGeometry(1)
  petal.scale(1, 0.16, 0.45)
  const petals = new T.InstancedMesh(petal, new T.MeshBasicMaterial({ color: '#d4853d' }), leaves.length)
  petals.frustumCulled = false
  world.add(petals)
  const dummy = new T.Object3D()
  let width = 0,
    height = 0
  const rig = new T.Vector2()
  function resize(w: number, h: number) {
    if (w < 1 || h < 1 || (width === w && height === h)) return
    width = w
    height = h
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.sqrt(1900000 / (w * h))))
    renderer.setSize(w, h, false)
    const aspect = w / h
    // Keep the centre clear for a 2.7 m arm span even in a portrait viewport.
    const vertical = Math.max(0.326, 0.3 / aspect)
    const horizontal = aspect * vertical
    const tilt = 0.085 - Math.min(0.079, Math.max(0, 0.87 - aspect) * 0.19)
    rig.set(horizontal, vertical)
    camera.aspect = aspect
    camera.position.set(0, 1.46, 5.4)
    camera.rotation.x = -Math.atan(tilt)
    camera.fov = (2 * Math.atan(vertical) * 180) / Math.PI
    camera.updateProjectionMatrix()
    uniforms.tilt.value = tilt
    uniforms.slope.value.copy(rig)
    const scale = Math.min(0.94, horizontal / 0.59)
    shore.scale.setScalar(scale)
    shore.position.set(0, -0.51 * (1 - scale), -12 * scale - 1.8)
    for (const [plant, side] of [
      [left, -1],
      [right, 1],
    ] as const) {
      const k = Math.min(1, horizontal / 0.52)
      plant.position.set(-side * horizontal * 2.77, 1.46 + 2.72 * (vertical - tilt) - 0.07 * k, 2.36)
      plant.scale.setScalar(k * (side < 0 ? 0.71 : 1.06))
    }
    // Cache the mirrored island once per camera change. The lake shader ripples it.
    world.visible = false
    shore.scale.y = -scale
    shore.position.y = -0.51 * (1 + scale)
    renderer.setRenderTarget(reflection)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    shore.scale.y = scale
    shore.position.y = -0.51 * (1 - scale)
    world.visible = true
  }

  function draw(t: number) {
    if (!width || !height) return
    uniforms.time.value = t
    left.rotation.z = Math.sin(t * 0.61) * 0.023 - 0.1
    right.rotation.z = Math.sin(t * 0.56 + 1.5) * 0.032 + 0.18
    leaves.forEach(({ x, phase, drift, speed, size, depth }, i) => {
      const u = (t * speed + phase) % 1
      dummy.position.set(
        (x + Math.sin(t * 0.74 + phase) * drift) * rig.x * depth,
        1.46 + (rig.y * (1.1 - 2.25 * u) - uniforms.tilt.value) * depth,
        5.4 - depth,
      )
      dummy.scale.setScalar(size * Math.min(1, rig.x * 2))
      dummy.rotation.set(phase + t * 0.93, phase + t * 0.64, t * 0.78 + phase)
      dummy.updateMatrix()
      petals.setMatrixAt(i, dummy.matrix)
    })
    petals.instanceMatrix.needsUpdate = true
    renderer.render(scene, camera)
  }
  function dispose() {
    scene.traverse((obj) => {
      if (obj instanceof T.Mesh) {
        obj.geometry.dispose()
        obj.material.dispose()
      }
    })
    petals.dispose()
    reflection.dispose()
    sky.dispose()
    floor.dispose()
    renderer.dispose()
  }
  return { draw, resize, dispose, anchor, camera }
}
