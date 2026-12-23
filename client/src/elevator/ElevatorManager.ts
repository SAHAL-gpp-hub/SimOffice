import {
  Scene,
  Vector3,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Color3,
  TransformNode,
  PointLight,
  DynamicTexture,
  ArcRotateCamera,
} from '@babylonjs/core';
import type { Environment, InteractionTrigger } from '../sceneBuilder';
import type { CharacterController } from '../characterController';

/**
 * Procedural Web Audio synthesizer for elevator audio feedback.
 * Generates crystal-clear chimes, motor hum, door glide swoosh, and call beeps
 * without external audio asset downloads.
 */
class ElevatorAudio {
  private ctx: AudioContext | null = null;
  private motorGain: GainNode | null = null;
  private motorOsc: OscillatorNode | null = null;

  private initCtx(): boolean {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return !!this.ctx;
    } catch {
      return false;
    }
  }

  /**
   * Classic two-tone elevator chime ("Ding-Dong!").
   */
  public playChime(isAscending: boolean = true) {
    if (!this.initCtx() || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const f1 = isAscending ? 523.25 : 783.99; // C5 or G5
      const f2 = isAscending ? 783.99 : 523.25; // G5 or C5

      this.playChimeTone(f1, now, 0.7);
      this.playChimeTone(f2, now + 0.22, 1.3);
    } catch {
      // Audio not permitted or interrupted
    }
  }

  private playChimeTone(freq: number, startTime: number, decayDuration: number) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0, startTime);
    gain.gain.linearRampToValueAtTime(0.25, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + decayDuration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + decayDuration);
  }

  /**
   * Filtered white noise door gliding swoosh.
   */
  public playDoorSound(action: 'open' | 'close') {
    if (!this.initCtx() || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const duration = 0.85;
      const sampleRate = this.ctx.sampleRate;
      const bufferSize = Math.floor(sampleRate * duration);
      const buffer = this.ctx.createBuffer(1, bufferSize, sampleRate);
      const data = buffer.getChannelData(0);

      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.4;
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(action === 'open' ? 440 : 360, now);
      filter.Q.setValueAtTime(1.8, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.07, now + 0.15);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      noise.start(now);
      noise.stop(now + duration);
    } catch {
      // Audio not permitted or interrupted
    }
  }

  /**
   * Low-frequency electric motor hum with pitch curve during elevator travel.
   */
  public startMotor(durationSec: number) {
    if (!this.initCtx() || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      this.motorOsc = this.ctx.createOscillator();
      this.motorGain = this.ctx.createGain();

      this.motorOsc.type = 'triangle';
      this.motorOsc.frequency.setValueAtTime(52, now);
      this.motorOsc.frequency.linearRampToValueAtTime(96, now + durationSec * 0.35);
      this.motorOsc.frequency.setValueAtTime(96, now + durationSec * 0.65);
      this.motorOsc.frequency.linearRampToValueAtTime(48, now + durationSec);

      this.motorGain.gain.setValueAtTime(0.001, now);
      this.motorGain.gain.linearRampToValueAtTime(0.065, now + 0.4);
      this.motorGain.gain.setValueAtTime(0.065, now + durationSec - 0.5);
      this.motorGain.gain.linearRampToValueAtTime(0.001, now + durationSec);

      this.motorOsc.connect(this.motorGain);
      this.motorGain.connect(this.ctx.destination);

      this.motorOsc.start(now);
      this.motorOsc.stop(now + durationSec);
    } catch {
      // Audio not permitted or interrupted
    }
  }

  public stopMotor() {
    if (!this.motorGain || !this.ctx) return;
    try {
      this.motorGain.gain.linearRampToValueAtTime(0.001, this.ctx.currentTime + 0.1);
    } catch {
      // Audio not permitted or interrupted
    }
  }

  /**
   * Crisp electronic double-pip for calling the elevator.
   */
  public playCallBeep() {
    if (!this.initCtx() || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      for (let i = 0; i < 2; i++) {
        const t = now + i * 0.12;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.12, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.08);
      }
    } catch {
      // Audio not permitted or interrupted
    }
  }
}

export class ElevatorManager {
  private scene: Scene;
  private env?: Environment;
  private currentFloor: 1 | 2 = 1;
  private isTransitioning: boolean = false;

  // Exterior Landing Doors
  public doorsF1_L!: Mesh;
  public doorsF1_R!: Mesh;
  public doorsF2_L!: Mesh;
  public doorsF2_R!: Mesh;

  // Cabin and Interior Doors
  public cabinRoot!: TransformNode;
  public cabinDoorL!: Mesh;
  public cabinDoorR!: Mesh;

  // In-cabin indicator & Car Operating Panel textures
  private indTexture!: DynamicTexture;
  private copTexture!: DynamicTexture;
  private btn1Mat!: StandardMaterial;
  private btn2Mat!: StandardMaterial;
  private lastIndUpdate = 0;

  // Audio synthesizer
  private audio = new ElevatorAudio();

  // Pending delayed door close timer (cleared if player re-enters quickly)
  private doorCloseTimer: ReturnType<typeof setTimeout> | null = null;

  // Dimensions & Coordinates
  private readonly capsuleHalfHeight = 0.9;
  private readonly doorSlideDist = 0.92;
  private readonly travelDurationSec = 2.0;
  private readonly floor1Y = 0.0;
  private readonly floor2Y = 14.0;
  private readonly vestibuleX = 26.8; // Clear standing spot well inside room so exit camera stays inside the wall

  constructor(scene: Scene) {
    this.scene = scene;
  }

  public init(
    env: Environment,
    doorsF1: { left: Mesh; right: Mesh },
    doorsF2?: { left: Mesh; right: Mesh }
  ) {
    this.env = env;
    this.doorsF1_L = doorsF1.left;
    this.doorsF1_R = doorsF1.right;
    if (doorsF2) {
      this.doorsF2_L = doorsF2.left;
      this.doorsF2_R = doorsF2.right;
    }

    this.buildCabin();
    this.buildFloorCallFixtures();
    this.registerTriggers(env);
  }

  public setFloor2Doors(doorsF2: { left: Mesh; right: Mesh }) {
    this.doorsF2_L = doorsF2.left;
    this.doorsF2_R = doorsF2.right;
  }

  private createBrushedMetalTexture(): DynamicTexture {
    const tex = new DynamicTexture('elevBrushedMetalTex', { width: 512, height: 512 }, this.scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#5B626D');
    grad.addColorStop(0.35, '#777F8B');
    grad.addColorStop(0.65, '#626974');
    grad.addColorStop(1, '#4C535E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Fine brushed hairline grain (low contrast so zero moiré)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    for (let y = 0; y < 512; y += 3) {
      ctx.fillRect(0, y, 512, 1);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.04)';
    for (let y = 1; y < 512; y += 5) {
      ctx.fillRect(0, y, 512, 1);
    }

    // Architectural vertical panel seams (3 equal luxury wall bays)
    for (const sx of [170, 342]) {
      ctx.fillStyle = 'rgba(12, 16, 22, 0.55)';
      ctx.fillRect(sx - 2, 0, 4, 512);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(sx + 2, 0, 2, 512);
    }

    // Horizontal recessed bronze accent reveal line at dado height
    ctx.fillStyle = '#33281E';
    ctx.fillRect(0, 336, 512, 8);
    ctx.fillStyle = 'rgba(214, 178, 128, 0.45)';
    ctx.fillRect(0, 338, 512, 3);

    tex.anisotropicFilteringLevel = 8;
    tex.update();
    return tex;
  }

  private createCabinFloorTexture(): DynamicTexture {
    const tex = new DynamicTexture('elevFloorTex', { width: 512, height: 512 }, this.scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

    // Dark honed Nero Marquina / terrazzo stone base
    ctx.fillStyle = '#1B1F26';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle mineral terrazzo flecks (deterministic PRNG)
    let seed = 0x9e3779b9;
    const rand = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 0xffffffff;
    };
    for (let i = 0; i < 650; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const r = 1 + rand() * 2.5;
      const shade = 45 + Math.floor(rand() * 55);
      ctx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade + 10}, 0.25)`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Double brass architectural perimeter inlay border
    ctx.strokeStyle = 'rgba(196, 160, 108, 0.65)';
    ctx.lineWidth = 6;
    ctx.strokeRect(26, 26, 460, 460);
    ctx.strokeStyle = 'rgba(196, 160, 108, 0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(42, 42, 428, 428);

    // Center diamond compass medallion
    ctx.strokeStyle = 'rgba(196, 160, 108, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(256, 180);
    ctx.lineTo(332, 256);
    ctx.lineTo(256, 332);
    ctx.lineTo(180, 256);
    ctx.closePath();
    ctx.stroke();

    tex.anisotropicFilteringLevel = 8;
    tex.update();
    return tex;
  }

  private createMirrorTexture(): DynamicTexture {
    const tex = new DynamicTexture('elevMirrorTex', { width: 512, height: 512 }, this.scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#141B26');
    grad.addColorStop(0.32, '#283444');
    grad.addColorStop(0.50, '#1B2430');
    grad.addColorStop(0.75, '#344457');
    grad.addColorStop(1, '#121821');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle soft diagonal architectural light reflection bands
    ctx.save();
    ctx.rotate(-0.48);
    ctx.fillStyle = 'rgba(200, 224, 255, 0.08)';
    ctx.fillRect(-120, 180, 760, 58);
    ctx.fillStyle = 'rgba(255, 240, 210, 0.06)';
    ctx.fillRect(-120, 260, 760, 22);
    ctx.restore();

    // Tinted bronze inner border sheen
    ctx.strokeStyle = 'rgba(212, 175, 122, 0.35)';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 504, 504);

    tex.update();
    return tex;
  }

  private createCeilingDiffuserTexture(): DynamicTexture {
    const tex = new DynamicTexture('elevCeilDiffuserTex', { width: 512, height: 512 }, this.scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

    const rg = ctx.createRadialGradient(256, 256, 20, 256, 256, 300);
    rg.addColorStop(0, '#FFFDF7');
    rg.addColorStop(0.7, '#F5EFE3');
    rg.addColorStop(1, '#D8CCB8');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle bronze coffered grid mullions
    ctx.strokeStyle = '#3B3025';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 498, 498);
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(256, 0); ctx.lineTo(256, 512);
    ctx.moveTo(0, 256); ctx.lineTo(512, 256);
    ctx.stroke();

    tex.update();
    return tex;
  }

  private updateCopTexture(activeFloor: 1 | 2) {
    if (!this.copTexture) return;
    const ctx = this.copTexture.getContext() as unknown as CanvasRenderingContext2D;

    // Dark anodized titanium faceplate
    const grad = ctx.createLinearGradient(0, 0, 256, 640);
    grad.addColorStop(0, '#1B2029');
    grad.addColorStop(0.5, '#252B36');
    grad.addColorStop(1, '#141820');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 640);

    // Brushed outer bezel stroke
    ctx.strokeStyle = '#8C7456';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 632);

    // Corner mounting screws
    ctx.fillStyle = '#6B7280';
    for (const [sx, sy] of [[24, 24], [232, 24], [24, 616], [232, 616]]) {
      ctx.beginPath(); ctx.arc(sx, sy, 5, 0, Math.PI * 2); ctx.fill();
    }

    // Mini top LED floor display
    ctx.fillStyle = '#050910';
    ctx.fillRect(34, 44, 188, 92);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(34, 44, 188, 92);
    ctx.fillStyle = activeFloor === 2 ? '#34D399' : '#38BDF8';
    ctx.font = 'bold 46px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`0${activeFloor}`, 128, 86);
    ctx.fillStyle = '#94A3B8';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(activeFloor === 2 ? 'FRONTEND' : 'BACKEND', 128, 120);

    // Divider line
    ctx.fillStyle = 'rgba(196, 160, 108, 0.45)';
    ctx.fillRect(32, 162, 192, 2);

    // Button rows
    const drawBtnRow = (y: number, num: string, label: string, active: boolean, accent: string) => {
      // Halo ring
      ctx.beginPath();
      ctx.arc(76, y, 36, 0, Math.PI * 2);
      ctx.fillStyle = active ? accent : '#0F141C';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = active ? '#FFFFFF' : '#475569';
      ctx.stroke();

      ctx.fillStyle = active ? '#04121D' : '#CBD5E1';
      ctx.font = 'bold 34px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(num, 76, y + 1);

      ctx.fillStyle = active ? '#FFFFFF' : '#94A3B8';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(label, 126, y - 6);
      ctx.fillStyle = active ? accent : '#64748B';
      ctx.font = '13px monospace';
      ctx.fillText(active ? 'ACTIVE' : 'SELECT', 126, y + 16);
    };

    drawBtnRow(242, '2', 'F2 LAB', activeFloor === 2, '#34D399');
    drawBtnRow(362, '1', 'F1 LAB', activeFloor === 1, '#38BDF8');

    // Bottom utility icons (door open / close / bell)
    ctx.fillStyle = 'rgba(196, 160, 108, 0.35)';
    ctx.fillRect(32, 444, 192, 2);

    const drawMiniBtn = (cx: number, symbol: string, color = '#94A3B8') => {
      ctx.beginPath();
      ctx.arc(cx, 504, 26, 0, Math.PI * 2);
      ctx.fillStyle = '#0F141C';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = color === '#F59E0B' ? 'rgba(245, 158, 11, 0.65)' : '#475569';
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(symbol, cx, 505);
    };
    drawMiniBtn(64, '◁|▷');
    drawMiniBtn(128, '▷|◁');
    drawMiniBtn(192, '!', '#F59E0B');

    // Brand engraving at bottom
    ctx.fillStyle = '#94A3B8';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SIMOFFICE HQ', 128, 578);
    ctx.fillStyle = '#64748B';
    ctx.font = '11px monospace';
    ctx.fillText('CAPACITY 12 · 1200KG', 128, 600);

    this.copTexture.update();

    if (this.btn1Mat && this.btn2Mat) {
      this.btn1Mat.emissiveColor = activeFloor === 1 ? new Color3(0.22, 0.74, 0.97) : new Color3(0.05, 0.16, 0.24);
      this.btn2Mat.emissiveColor = activeFloor === 2 ? new Color3(0.20, 0.83, 0.60) : new Color3(0.04, 0.18, 0.12);
    }
  }

  private buildCabin() {
    this.cabinRoot = new TransformNode('elevatorCabinRoot', this.scene);
    this.cabinRoot.position = new Vector3(31.2, this.floor1Y, 0);

    // Architectural dark stone floor material
    const stoneFloorTex = this.createCabinFloorTexture();
    const cabinFloorMat = new StandardMaterial('elevCabinFloorMat', this.scene);
    cabinFloorMat.diffuseTexture = stoneFloorTex;
    cabinFloorMat.specularColor = new Color3(0.32, 0.30, 0.28);
    cabinFloorMat.specularPower = 48;
    cabinFloorMat.backFaceCulling = false;

    const cabinShellMat = new StandardMaterial('elevCabinMat', this.scene);
    cabinShellMat.diffuseColor = new Color3(0.14, 0.16, 0.20);
    cabinShellMat.specularColor = new Color3(0.25, 0.25, 0.30);
    cabinShellMat.backFaceCulling = false;

    // Hairline brushed stainless steel paneling texture with vertical seams + bronze dado line
    const brushedTex = this.createBrushedMetalTexture();
    const metalMat = new StandardMaterial('elevCabinMetalMat', this.scene);
    metalMat.diffuseTexture = brushedTex;
    metalMat.specularColor = new Color3(0.65, 0.68, 0.72);
    metalMat.specularPower = 56;
    metalMat.backFaceCulling = false;

    // Warm champagne bronze architectural trim, baseboards & handrails
    const bronzeMat = new StandardMaterial('elevBronzeMat', this.scene);
    bronzeMat.diffuseColor = new Color3(0.46, 0.36, 0.24);
    bronzeMat.specularColor = new Color3(0.82, 0.68, 0.48);
    bronzeMat.specularPower = 52;
    bronzeMat.backFaceCulling = false;

    // Dark anodized door frame / jamb casing
    const darkTrimMat = new StandardMaterial('elevDarkTrimMat', this.scene);
    darkTrimMat.diffuseColor = new Color3(0.11, 0.12, 0.15);
    darkTrimMat.specularColor = new Color3(0.45, 0.45, 0.50);
    darkTrimMat.specularPower = 40;
    darkTrimMat.backFaceCulling = false;

    // Smoked architectural mirror with soft diagonal reflection sheen
    const mirrorTex = this.createMirrorTexture();
    const mirrorMat = new StandardMaterial('elevMirrorMat', this.scene);
    mirrorMat.diffuseTexture = mirrorTex;
    mirrorMat.emissiveTexture = mirrorTex;
    mirrorMat.emissiveColor = new Color3(0.25, 0.30, 0.38);
    mirrorMat.specularColor = new Color3(0.95, 0.95, 1.0);
    mirrorMat.specularPower = 120;
    mirrorMat.backFaceCulling = false;

    // Subtle warm linear cove accent strip
    const coveMat = new StandardMaterial('elevCoveMat', this.scene);
    coveMat.diffuseColor = new Color3(1.0, 0.94, 0.82);
    coveMat.emissiveColor = new Color3(1.0, 0.90, 0.72);
    coveMat.disableLighting = true;

    // 1. Cabin Floor (terrazzo stone with brass inlay border)
    const floor = MeshBuilder.CreateBox('elevCabinFloor', { width: 2.3, height: 0.1, depth: 2.2 }, this.scene);
    floor.parent = this.cabinRoot;
    floor.position = new Vector3(0, 0.05, 0);
    floor.material = cabinFloorMat;
    floor.checkCollisions = true;

    // Fluted Bronze Threshold Sill Plate at cabin entrance (x = -1.14)
    const sill = MeshBuilder.CreateBox('elevThresholdSill', { width: 0.14, height: 0.02, depth: 2.16 }, this.scene);
    sill.parent = this.cabinRoot;
    sill.position = new Vector3(-1.14, 0.105, 0);
    sill.material = bronzeMat;

    // 2. Coffered Cabin Ceiling with Warm Backlit Opal Diffuser Panel
    const ceil = MeshBuilder.CreateBox('elevCabinCeil', { width: 2.3, height: 0.1, depth: 2.2 }, this.scene);
    ceil.parent = this.cabinRoot;
    ceil.position = new Vector3(0, 2.75, 0);
    ceil.material = cabinShellMat;
    ceil.checkCollisions = true;

    const ceilDiffTex = this.createCeilingDiffuserTexture();
    const ceilDiffMat = new StandardMaterial('elevCeilDiffMat', this.scene);
    ceilDiffMat.diffuseTexture = ceilDiffTex;
    ceilDiffMat.emissiveTexture = ceilDiffTex;
    ceilDiffMat.emissiveColor = new Color3(0.95, 0.90, 0.82);
    ceilDiffMat.disableLighting = true;

    const ceilPanel = MeshBuilder.CreateBox('elevCeilPanel', { width: 1.78, height: 0.02, depth: 1.68 }, this.scene);
    ceilPanel.parent = this.cabinRoot;
    ceilPanel.position = new Vector3(0, 2.69, 0);
    ceilPanel.material = ceilDiffMat;

    // Subtle warm linear cove strips framing ceiling edges
    const coveN = MeshBuilder.CreateBox('elevCoveN', { width: 2.05, height: 0.025, depth: 0.03 }, this.scene);
    coveN.parent = this.cabinRoot;
    coveN.position = new Vector3(0, 2.68, 0.99);
    coveN.material = coveMat;

    const coveS = MeshBuilder.CreateBox('elevCoveS', { width: 2.05, height: 0.025, depth: 0.03 }, this.scene);
    coveS.parent = this.cabinRoot;
    coveS.position = new Vector3(0, 2.68, -0.99);
    coveS.material = coveMat;

    // 3. Cabin Walls with Brushed Stainless Paneling & Bronze Baseboards
    // Rear Wall (East wall of cabin)
    const wallE = MeshBuilder.CreateBox('elevCabinWallE', { width: 0.1, height: 2.7, depth: 2.2 }, this.scene);
    wallE.parent = this.cabinRoot;
    wallE.position = new Vector3(1.1, 1.4, 0);
    wallE.material = metalMat;
    wallE.checkCollisions = true;

    // Beveled Bronze-Framed Smoked Mirror on rear wall
    const mirror = MeshBuilder.CreateBox('elevMirror', { width: 0.02, height: 1.85, depth: 1.45 }, this.scene);
    mirror.parent = this.cabinRoot;
    mirror.position = new Vector3(1.035, 1.50, 0);
    mirror.material = mirrorMat;

    const mFrameT = MeshBuilder.CreateBox('elevMirrorFrameT', { width: 0.04, height: 0.05, depth: 1.53 }, this.scene);
    mFrameT.parent = this.cabinRoot; mFrameT.position = new Vector3(1.03, 2.435, 0); mFrameT.material = bronzeMat;
    const mFrameB = MeshBuilder.CreateBox('elevMirrorFrameB', { width: 0.04, height: 0.05, depth: 1.53 }, this.scene);
    mFrameB.parent = this.cabinRoot; mFrameB.position = new Vector3(1.03, 0.565, 0); mFrameB.material = bronzeMat;
    const mFrameN = MeshBuilder.CreateBox('elevMirrorFrameN', { width: 0.04, height: 1.92, depth: 0.045 }, this.scene);
    mFrameN.parent = this.cabinRoot; mFrameN.position = new Vector3(1.03, 1.50, 0.74); mFrameN.material = bronzeMat;
    const mFrameS = MeshBuilder.CreateBox('elevMirrorFrameS', { width: 0.04, height: 1.92, depth: 0.045 }, this.scene);
    mFrameS.parent = this.cabinRoot; mFrameS.position = new Vector3(1.03, 1.50, -0.74); mFrameS.material = bronzeMat;

    // North Wall
    const wallN = MeshBuilder.CreateBox('elevCabinWallN', { width: 2.3, height: 2.7, depth: 0.1 }, this.scene);
    wallN.parent = this.cabinRoot;
    wallN.position = new Vector3(0, 1.4, 1.1);
    wallN.material = metalMat;
    wallN.checkCollisions = true;

    // South Wall
    const wallS = MeshBuilder.CreateBox('elevCabinWallS', { width: 2.3, height: 2.7, depth: 0.1 }, this.scene);
    wallS.parent = this.cabinRoot;
    wallS.position = new Vector3(0, 1.4, -1.1);
    wallS.material = metalMat;
    wallS.checkCollisions = true;

    // Bronze Architectural Kickplates / Baseboards (14cm tall)
    const kickE = MeshBuilder.CreateBox('elevKickE', { width: 0.02, height: 0.14, depth: 2.1 }, this.scene);
    kickE.parent = this.cabinRoot; kickE.position = new Vector3(1.04, 0.17, 0); kickE.material = bronzeMat;
    const kickN = MeshBuilder.CreateBox('elevKickN', { width: 2.14, height: 0.14, depth: 0.02 }, this.scene);
    kickN.parent = this.cabinRoot; kickN.position = new Vector3(-0.02, 0.17, 1.04); kickN.material = bronzeMat;
    const kickS = MeshBuilder.CreateBox('elevKickS', { width: 2.14, height: 0.14, depth: 0.02 }, this.scene);
    kickS.parent = this.cabinRoot; kickS.position = new Vector3(-0.02, 0.17, -1.04); kickS.material = bronzeMat;

    // Interior Dark Anodized Doorway Jamb & Header Casing
    const jambN = MeshBuilder.CreateBox('elevJambN', { width: 0.12, height: 2.68, depth: 0.06 }, this.scene);
    jambN.parent = this.cabinRoot; jambN.position = new Vector3(-1.07, 1.4, 1.05); jambN.material = darkTrimMat;
    const jambS = MeshBuilder.CreateBox('elevJambS', { width: 0.12, height: 2.68, depth: 0.06 }, this.scene);
    jambS.parent = this.cabinRoot; jambS.position = new Vector3(-1.07, 1.4, -1.05); jambS.material = darkTrimMat;
    const jambTop = MeshBuilder.CreateBox('elevJambTop', { width: 0.12, height: 0.08, depth: 2.16 }, this.scene);
    jambTop.parent = this.cabinRoot; jambTop.position = new Vector3(-1.07, 2.69, 0); jambTop.material = darkTrimMat;

    // Corner bronze vertical pilasters hiding wall intersections
    for (const cz of [-1.03, 1.03]) {
      const corner = MeshBuilder.CreateBox(`elevCorner_${cz}`, { width: 0.045, height: 2.62, depth: 0.045 }, this.scene);
      corner.parent = this.cabinRoot;
      corner.position = new Vector3(1.03, 1.4, cz);
      corner.material = bronzeMat;
    }

    // 4. Interior Sliding Cabin Doors (framed smoked glass so shaft speed strips glow cleanly through)
    const cabinDoorMat = new StandardMaterial('elevCabinDoorMat', this.scene);
    cabinDoorMat.diffuseColor = new Color3(0.14, 0.20, 0.28);
    cabinDoorMat.specularColor = new Color3(0.95, 0.98, 1.0);
    cabinDoorMat.specularPower = 96;
    cabinDoorMat.alpha = 0.42;
    cabinDoorMat.backFaceCulling = false;

    const cabinDoorW = 1.08;
    const cabinDoorH = 2.60;
    const cabinDoorT = 0.03;

    const addDoorPerimeterFrame = (door: Mesh, side: 'L' | 'R') => {
      const fThick = 0.045;
      const topBar = MeshBuilder.CreateBox(`elevDoorFrameTop_${side}`, { width: 0.042, height: fThick, depth: cabinDoorW }, this.scene);
      topBar.parent = door; topBar.position = new Vector3(0, cabinDoorH / 2 - fThick / 2, 0); topBar.material = bronzeMat;
      const botBar = MeshBuilder.CreateBox(`elevDoorFrameBot_${side}`, { width: 0.042, height: 0.14, depth: cabinDoorW }, this.scene);
      botBar.parent = door; botBar.position = new Vector3(0, -cabinDoorH / 2 + 0.07, 0); botBar.material = darkTrimMat;
      const outerStile = MeshBuilder.CreateBox(`elevDoorStileOuter_${side}`, { width: 0.042, height: cabinDoorH, depth: 0.05 }, this.scene);
      outerStile.parent = door; outerStile.position = new Vector3(0, 0, side === 'L' ? -cabinDoorW / 2 + 0.025 : cabinDoorW / 2 - 0.025); outerStile.material = darkTrimMat;
      const innerStile = MeshBuilder.CreateBox(`elevDoorStileInner_${side}`, { width: 0.044, height: cabinDoorH, depth: 0.045 }, this.scene);
      innerStile.parent = door; innerStile.position = new Vector3(0, 0, side === 'L' ? cabinDoorW / 2 - 0.022 : -cabinDoorW / 2 + 0.022); innerStile.material = bronzeMat;
    };

    this.cabinDoorL = MeshBuilder.CreateBox('elevCabinDoorL', { width: cabinDoorT, height: cabinDoorH, depth: cabinDoorW }, this.scene);
    this.cabinDoorL.parent = this.cabinRoot;
    this.cabinDoorL.position = new Vector3(-1.12, 1.4, -0.55);
    this.cabinDoorL.material = cabinDoorMat;
    addDoorPerimeterFrame(this.cabinDoorL, 'L');

    this.cabinDoorR = MeshBuilder.CreateBox('elevCabinDoorR', { width: cabinDoorT, height: cabinDoorH, depth: cabinDoorW }, this.scene);
    this.cabinDoorR.parent = this.cabinRoot;
    this.cabinDoorR.position = new Vector3(-1.12, 1.4, 0.55);
    this.cabinDoorR.material = cabinDoorMat;
    addDoorPerimeterFrame(this.cabinDoorR, 'R');

    // Vertical Bronze Hand Grip Rails on Cabin Doors
    const gripL = MeshBuilder.CreateBox('elevCabinDoorGripL', { width: 0.025, height: 1.5, depth: 0.03 }, this.scene);
    gripL.parent = this.cabinDoorL;
    gripL.position = new Vector3(0.03, -0.05, cabinDoorW / 2 - 0.05);
    gripL.material = bronzeMat;

    const gripR = MeshBuilder.CreateBox('elevCabinDoorGripR', { width: 0.025, height: 1.5, depth: 0.03 }, this.scene);
    gripR.parent = this.cabinDoorR;
    gripR.position = new Vector3(0.03, -0.05, -cabinDoorW / 2 + 0.05);
    gripR.material = bronzeMat;

    // 5. Champagne Bronze Handrails with Wall-Mount Standoff Brackets
    const addHandrail = (
      name: string,
      length: number,
      x: number,
      z: number,
      axis: 'X' | 'Z',
      wallDir: Vector3,
    ) => {
      const rail = MeshBuilder.CreateCylinder(name, { height: length, diameter: 0.044, tessellation: 16 }, this.scene);
      rail.parent = this.cabinRoot;
      rail.rotation = axis === 'X' ? new Vector3(0, 0, Math.PI / 2) : new Vector3(Math.PI / 2, 0, 0);
      rail.position = new Vector3(x, 0.94, z);
      rail.material = bronzeMat;

      // 3 sleek standoff brackets anchoring rail to cabin wall
      for (const offset of [-length * 0.36, 0, length * 0.36]) {
        const bx = axis === 'X' ? x + offset : x;
        const bz = axis === 'Z' ? z + offset : z;
        const bracket = MeshBuilder.CreateCylinder(`${name}_brk_${offset.toFixed(1)}`, { height: 0.08, diameter: 0.022, tessellation: 10 }, this.scene);
        bracket.parent = this.cabinRoot;
        if (Math.abs(wallDir.x) > 0.5) {
          bracket.rotation = new Vector3(0, 0, Math.PI / 2);
        } else {
          bracket.rotation = new Vector3(Math.PI / 2, 0, 0);
        }
        bracket.position = new Vector3(bx + wallDir.x * 0.04, 0.94, bz + wallDir.z * 0.04);
        bracket.material = darkTrimMat;
      }
    };

    addHandrail('elevRailN', 1.86, 0.02, 0.96, 'X', new Vector3(0, 0, 1));
    addHandrail('elevRailS', 1.86, 0.02, -0.96, 'X', new Vector3(0, 0, -1));
    addHandrail('elevRailE', 1.76, 0.96, 0, 'Z', new Vector3(1, 0, 0));

    // 6. Labeled Luxury Car Operating Panel (COP) on South Wall
    this.copTexture = new DynamicTexture('elevCopTex', { width: 256, height: 640 }, this.scene, false);
    const copMat = new StandardMaterial('elevCopMat', this.scene);
    copMat.diffuseTexture = this.copTexture;
    copMat.emissiveTexture = this.copTexture;
    copMat.emissiveColor = new Color3(0.75, 0.78, 0.85);
    copMat.specularColor = new Color3(0.5, 0.5, 0.55);
    copMat.backFaceCulling = true;

    const copHousing = MeshBuilder.CreateBox('elevCopHousing', { width: 0.30, height: 0.72, depth: 0.032 }, this.scene);
    copHousing.parent = this.cabinRoot;
    copHousing.position = new Vector3(-0.42, 1.44, -1.032);
    copHousing.material = bronzeMat;

    const copFace = MeshBuilder.CreatePlane('elevCopFace', { width: 0.28, height: 0.69, sideOrientation: Mesh.FRONTSIDE }, this.scene);
    copFace.parent = this.cabinRoot;
    copFace.position = new Vector3(-0.42, 1.44, -1.013);
    copFace.rotation = new Vector3(0, Math.PI, 0); // Faces +Z (North) cleanly into cabin toward camera & passenger
    copFace.material = copMat;

    // Subtle physical tactile button rim rings matching active floor state
    this.btn2Mat = new StandardMaterial('elevBtn2Mat', this.scene);
    this.btn2Mat.diffuseColor = new Color3(0.12, 0.78, 0.55);
    this.btn2Mat.emissiveColor = new Color3(0.04, 0.18, 0.12);

    this.btn1Mat = new StandardMaterial('elevBtn1Mat', this.scene);
    this.btn1Mat.diffuseColor = new Color3(0.22, 0.74, 0.97);
    this.btn1Mat.emissiveColor = new Color3(0.22, 0.74, 0.97);

    // Thin edge indicator LED pips alongside the COP housing
    const pip2 = MeshBuilder.CreateBox('elevPip2', { width: 0.012, height: 0.08, depth: 0.012 }, this.scene);
    pip2.parent = this.cabinRoot; pip2.position = new Vector3(-0.568, 1.52, -1.015); pip2.material = this.btn2Mat;
    const pip1 = MeshBuilder.CreateBox('elevPip1', { width: 0.012, height: 0.08, depth: 0.012 }, this.scene);
    pip1.parent = this.cabinRoot; pip1.position = new Vector3(-0.568, 1.38, -1.015); pip1.material = this.btn1Mat;

    this.updateCopTexture(1);

    // 7. In-Cabin Overhead Digital LED Status Indicator Display
    this.indTexture = new DynamicTexture('elevIndTex', { width: 512, height: 128 }, this.scene, false);
    this.updateIndicatorText('FLOOR 1 // BACKEND ENGINE ROOM');

    const indMat = new StandardMaterial('elevIndMat', this.scene);
    indMat.diffuseTexture = this.indTexture;
    indMat.emissiveTexture = this.indTexture;
    indMat.backFaceCulling = true;

    const indBezel = MeshBuilder.CreateBox('elevIndBezel', { width: 0.04, height: 0.34, depth: 1.26 }, this.scene);
    indBezel.parent = this.cabinRoot;
    indBezel.position = new Vector3(-1.09, 2.45, 0);
    indBezel.material = darkTrimMat;

    const indPlane = MeshBuilder.CreatePlane('elevIndPlane', { width: 1.2, height: 0.3, sideOrientation: Mesh.FRONTSIDE }, this.scene);
    indPlane.parent = this.cabinRoot;
    indPlane.position = new Vector3(-1.066, 2.45, 0);
    indPlane.rotation = new Vector3(0, -Math.PI / 2, 0); // Faces +X (East) directly into cabin towards passenger; hidden from outside so it never appears mirrored
    indPlane.material = indMat;

    // 8. Warm recessed LED downlight inside cabin
    const cabinLight = new PointLight('elevCabinLight', new Vector3(0, 2.52, 0), this.scene);
    cabinLight.parent = this.cabinRoot;
    cabinLight.intensity = 1.15;
    cabinLight.diffuse = new Color3(1.0, 0.94, 0.85);
    cabinLight.range = 5.8;

    // 9. Full-Height Structural Elevator Shaft Enclosure (Y = 0m to 18m)
    // Ensures the cabin is always traveling inside a real architectural concrete/steel enclosure
    const shaftMat = new StandardMaterial('elevShaftMat', this.scene);
    shaftMat.diffuseColor = new Color3(0.10, 0.11, 0.13);
    shaftMat.specularColor = new Color3(0.18, 0.18, 0.22);
    shaftMat.backFaceCulling = false;

    // East shaft rear wall (x = 32.38)
    const shaftE = MeshBuilder.CreateBox('elevShaftE', { width: 0.15, height: 18.0, depth: 2.8 }, this.scene);
    shaftE.position.set(32.38, 9.0, 0);
    shaftE.material = shaftMat;

    // North shaft wall (z = 1.25)
    const shaftN = MeshBuilder.CreateBox('elevShaftN', { width: 2.6, height: 18.0, depth: 0.15 }, this.scene);
    shaftN.position.set(31.2, 9.0, 1.25);
    shaftN.material = shaftMat;

    // South shaft wall (z = -1.25)
    const shaftS = MeshBuilder.CreateBox('elevShaftS', { width: 2.6, height: 18.0, depth: 0.15 }, this.scene);
    shaftS.position.set(31.2, 9.0, -1.25);
    shaftS.material = shaftMat;

    // West shaft wall between floors (x = 30.08, from Y = 2.8 to 14.0)
    const shaftMidH = 14.0 - 2.8;
    const shaftW = MeshBuilder.CreateBox('elevShaftW_Mid', { width: 0.15, height: shaftMidH, depth: 2.8 }, this.scene);
    shaftW.position.set(30.08, 2.8 + shaftMidH / 2, 0);
    shaftW.material = shaftMat;

    // 10. Animated feeling of speed: vertical LED guide rails & horizontal floor-marker strips inside the shaft
    const guideMat = new StandardMaterial('elevShaftGuideMat', this.scene);
    guideMat.diffuseColor = new Color3(0.1, 0.65, 0.95);
    guideMat.emissiveColor = new Color3(0.18, 0.72, 1.0);
    guideMat.disableLighting = true;

    for (const gz of [-0.95, 0.95]) {
      const rail = MeshBuilder.CreateBox(`elevShaftRail_${gz}`, { width: 0.04, height: 17.6, depth: 0.04 }, this.scene);
      rail.position.set(30.2, 9.0, gz);
      rail.material = guideMat;
    }

    const markerMat = new StandardMaterial('elevShaftMarkerMat', this.scene);
    markerMat.diffuseColor = new Color3(0.22, 0.82, 0.78);
    markerMat.emissiveColor = new Color3(0.22, 0.82, 0.78);
    markerMat.disableLighting = true;

    for (let y = 3.5; y <= 13.5; y += 1.65) {
      const strip = MeshBuilder.CreateBox(`elevShaftStrip_${y.toFixed(1)}`, { width: 0.03, height: 0.06, depth: 1.75 }, this.scene);
      strip.position.set(30.2, y, 0);
      strip.material = markerMat;
    }
  }

  private buildFloorCallFixtures() {
    const bronzeMat = new StandardMaterial('elevCallBezelMat', this.scene);
    bronzeMat.diffuseColor = new Color3(0.25, 0.22, 0.18);
    bronzeMat.specularColor = new Color3(0.6, 0.5, 0.4);

    const callLightMat = new StandardMaterial('elevCallLightMat', this.scene);
    callLightMat.diffuseColor = new Color3(0.2, 0.7, 0.9);
    callLightMat.emissiveColor = new Color3(0.15, 0.6, 0.85);

    // Floor 1 Exterior Call Fixture
    const callF1 = MeshBuilder.CreateBox('callPlateF1', { width: 0.04, height: 0.28, depth: 0.12 }, this.scene);
    callF1.position.set(29.95, 1.3, -1.35);
    callF1.material = bronzeMat;

    const chevronF1 = MeshBuilder.CreateCylinder('callChevronF1', { height: 0.02, diameter: 0.04 }, this.scene);
    chevronF1.rotation.set(0, 0, Math.PI / 2);
    chevronF1.position.set(29.92, 1.35, -1.35);
    chevronF1.material = callLightMat;

    // Floor 2 Exterior Call Fixture
    const callF2 = MeshBuilder.CreateBox('callPlateF2', { width: 0.04, height: 0.28, depth: 0.12 }, this.scene);
    callF2.position.set(29.95, 15.3, -1.35);
    callF2.material = bronzeMat;

    const chevronF2 = MeshBuilder.CreateCylinder('callChevronF2', { height: 0.02, diameter: 0.04 }, this.scene);
    chevronF2.rotation.set(0, 0, Math.PI / 2);
    chevronF2.position.set(29.92, 15.25, -1.35);
    chevronF2.material = callLightMat;
  }

  public updateIndicatorText(title: string, subtext?: string, progress?: number) {
    if (!this.indTexture) return;
    const now = performance.now();
    if (progress !== undefined && now - this.lastIndUpdate < 90) return; // Cap at ~11Hz during continuous travel
    this.lastIndUpdate = now;

    const ctx = this.indTexture.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = '#070D14';
    ctx.fillRect(0, 0, 512, 128);

    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 504, 120);

    ctx.fillStyle = '#38BDF8';
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(title, 256, 48);

    if (progress !== undefined) {
      // Progress bar
      const barW = 380;
      const barH = 14;
      const barX = (512 - barW) / 2;
      const barY = 66;

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
      ctx.lineWidth = 2;
      ctx.strokeRect(barX, barY, barW, barH);

      const fillW = Math.max(0, Math.min(barW, barW * progress));
      ctx.fillStyle = '#38BDF8';
      if (fillW > 4) {
        ctx.fillRect(barX + 2, barY + 2, fillW - 4, barH - 4);
      }

      ctx.fillStyle = '#94A3B8';
      ctx.font = '15px monospace';
      const pctText = `${Math.round(progress * 100)}% // TRANSIT IN PROGRESS`;
      ctx.fillText(subtext || pctText, 256, 108);
    } else {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '16px monospace';
      ctx.fillText(subtext || 'HIGH-SPEED TRANSIT // OMNICART HQ', 256, 92);
    }

    this.indTexture.update();
  }

  private registerTriggers(env: Environment) {
    // Floor 1 Portal Trigger
    env.triggers.push({
      id: 'elev_call_f1',
      type: 'ELEVATOR',
      position: new Vector3(28.6, 1.0, 0),
      radius: 2.8,
      promptText: '[E] Take Elevator to Floor 2 (Frontend Studio)',
    });

    // Floor 2 Portal Trigger
    env.triggers.push({
      id: 'elev_call_f2',
      type: 'ELEVATOR',
      position: new Vector3(28.6, 15.0, 0),
      radius: 2.8,
      promptText: '[E] Take Elevator to Floor 1 (Backend Lab)',
    });
  }

  public async handleTrigger(trigger: InteractionTrigger, controller: CharacterController): Promise<void> {
    if (this.isTransitioning) return;

    await this.env?.ensureFloor2Ready?.();

    // Detect which floor player is currently interacting from
    const playerMesh = controller.getMesh();
    const playerFloor: 1 | 2 = (trigger.id === 'elev_call_f1' || playerMesh.position.y < 7.0) ? 1 : 2;
    const targetFloor: 1 | 2 = playerFloor === 1 ? 2 : 1;

    await this.rideElevator(playerFloor, targetFloor, controller);
  }

  /**
   * The complete, silky-smooth elevator ride sequence.
   */
  public async rideElevator(
    fromFloor: 1 | 2,
    targetFloor: 1 | 2,
    controller: CharacterController
  ): Promise<void> {
    if (this.isTransitioning) return;
    this.isTransitioning = true;
    if (this.doorCloseTimer) {
      clearTimeout(this.doorCloseTimer);
      this.doorCloseTimer = null;
    }

    const playerMesh = controller.getMesh();
    const camera = controller.getCamera();

    // 1. Deactivate controls & suspend character physics during elevator ride
    controller.setControlsActive(false);
    controller.setInElevator(true);

    const origCameraCheckCollisions = camera.checkCollisions;
    // Disable camera collisions to prevent jerky wall pinching inside compact cabin
    camera.checkCollisions = false;

    // Detach canvas mouse controls so user dragging mouse cannot push camera through walls
    const renderingCanvas = this.scene.getEngine().getRenderingCanvas();
    if (renderingCanvas) {
      camera.detachControl();
    }

    // 2. Check if elevator is already at caller's floor. If not, summon it!
    if (this.currentFloor !== fromFloor) {
      this.audio.playCallBeep();
      this.showElevatorToast(`Elevator called to Floor ${fromFloor}...`);
      this.updateIndicatorText(`TRANSIT ➔ FLOOR ${fromFloor}`, 'DISPATCHING TO CALLER');

      const summonStartY = this.currentFloor === 1 ? this.floor1Y : this.floor2Y;
      const summonTargetY = fromFloor === 1 ? this.floor1Y : this.floor2Y;

      await this.animateEmptyCabinTravel(summonStartY, summonTargetY, 1.2);
      this.currentFloor = fromFloor;
      this.audio.playChime(fromFloor === 2);
    }

    const startFloorY = fromFloor === 1 ? this.floor1Y : this.floor2Y;
    const targetFloorY = targetFloor === 1 ? this.floor1Y : this.floor2Y;

    const fromLandingDoors = fromFloor === 1
      ? { l: this.doorsF1_L, r: this.doorsF1_R }
      : { l: this.doorsF2_L, r: this.doorsF2_R };

    // 3. Open doors smoothly (Landing doors + Interior Cabin doors)
    this.updateIndicatorText(`FLOOR ${fromFloor} // BOARDING`, 'DOORS OPENING');
    await this.animateDoorPairs(
      [fromLandingDoors, { l: this.cabinDoorL, r: this.cabinDoorR }],
      'open',
      0.55
    );

    // 4. Smoothly walk character from outside into cabin center with clean 3/4 interior framing
    const insideCharPos = new Vector3(31.1, startFloorY + this.capsuleHalfHeight, 0.0);
    // Camera sits comfortably at (32.14, startFloorY + 1.59, 0.39) inside the rear corner,
    // framing the character, smoked glass doors, shaft lights, and overhead LED indicator without clipping the cap.
    const insideCamTarget = new Vector3(30.75, startFloorY + 1.28, -0.10);

    await Promise.all([
      this.animateCharacterWalk(controller, insideCharPos, Math.PI / 2, 0.72),
      this.animateCameraTo(camera, insideCamTarget, 1.50, 0.34, 1.36, 0.72),
    ]);

    // Switch to idle before turning in-place so feet don't slide
    controller.model.playAnim('idle');
    await this.animateCharacterTurn(controller, -Math.PI / 2, 0.28);

    // 5. Close doors
    this.updateIndicatorText('DOORS CLOSING // STAND CLEAR');
    await this.animateDoorPairs(
      [fromLandingDoors, { l: this.cabinDoorL, r: this.cabinDoorR }],
      'close',
      0.52
    );

    // 6. Vertical Travel with smooth quintic easing, motor audio, shaft speed bars & live LED telemetry
    this.showElevatorToast(
      targetFloor === 2
        ? '▲ Ascending to Floor 2 — Frontend Studio'
        : '▼ Descending to Floor 1 — Backend Lab'
    );

    await this.animateVerticalTravel(
      startFloorY,
      targetFloorY,
      targetFloor,
      playerMesh,
      camera,
      controller
    );

    // 7. Arrival at destination floor
    this.currentFloor = targetFloor;
    this.updateCopTexture(targetFloor);
    this.env?.setActiveFloor?.(targetFloor);
    const badge = document.getElementById('floorBadgeText');
    if (badge) {
      badge.innerText = targetFloor === 2 ? 'FLOOR 2 · FRONTEND' : 'FLOOR 1 · BACKEND';
    }
    this.audio.playChime(targetFloor === 2);
    this.updateIndicatorText(
      targetFloor === 2 ? 'ARRIVED // FLOOR 2: FRONTEND' : 'ARRIVED // FLOOR 1: BACKEND',
      'WELCOME'
    );

    await this.delay(140);

    const toLandingDoors = targetFloor === 1
      ? { l: this.doorsF1_L, r: this.doorsF1_R }
      : { l: this.doorsF2_L, r: this.doorsF2_R };

    // 8. Open doors at destination floor
    await this.animateDoorPairs(
      [toLandingDoors, { l: this.cabinDoorL, r: this.cabinDoorR }],
      'open',
      0.55
    );

    this.showElevatorToast(
      targetFloor === 2
        ? 'Floor 2 · Frontend Engineering Studio'
        : 'Floor 1 · Backend Engineering Lab'
    );

    // 9. Walk character well out into the landing vestibule so the trailing camera
    // (at x ≈ 26.8 + 2.6 * sin(1.32) ≈ 29.32) sits cleanly INSIDE the room, never behind the east wall (x = 30.0)!
    const exitTarget = new Vector3(this.vestibuleX, targetFloorY + this.capsuleHalfHeight, 0.0);
    await Promise.all([
      this.animateCharacterWalk(controller, exitTarget, -Math.PI / 2, 0.82),
      this.animateCameraTo(camera, exitTarget.add(new Vector3(0, 1.45, 0)), 2.6, 0.0, 1.32, 0.82),
    ]);

    controller.model.playAnim('idle');

    // 10. Restore camera collisions, re-attach mouse controls & re-enable player controls
    camera.checkCollisions = origCameraCheckCollisions;
    if (renderingCanvas) {
      camera.attachControl(renderingCanvas, true);
    }
    controller.setInElevator(false);
    controller.setControlsActive(true);
    this.isTransitioning = false;

    // 11. After 1.2s delay, close doors smoothly behind player
    this.doorCloseTimer = setTimeout(() => {
      this.doorCloseTimer = null;
      if (!this.isTransitioning) {
        void this.animateDoorPairs(
          [toLandingDoors, { l: this.cabinDoorL, r: this.cabinDoorR }],
          'close',
          0.55
        );
      }
    }, 1200);
  }

  /**
   * Animates one or more door pairs simultaneously with smooth cubic easing.
   */
  private animateDoorPairs(
    doorPairs: Array<{ l: Mesh; r: Mesh }>,
    action: 'open' | 'close',
    durationSec: number = 0.85
  ): Promise<void> {
    return new Promise((resolve) => {
      const startTime = performance.now();
      const durationMs = durationSec * 1000;

      const baseZL = -0.55;
      const baseZR = 0.55;
      const openZL = baseZL - this.doorSlideDist;
      const openZR = baseZR + this.doorSlideDist;

      const targetZL = action === 'open' ? openZL : baseZL;
      const targetZR = action === 'open' ? openZR : baseZR;

      const initialPositions = doorPairs.map((p) => ({
        lStart: p.l.position.z,
        rStart: p.r.position.z,
      }));

      this.audio.playDoorSound(action);

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const observer = this.scene.onBeforeRenderObservable.add(() => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1.0, elapsed / durationMs);
        const eased = easeInOutCubic(progress);

        doorPairs.forEach((pair, idx) => {
          const { lStart, rStart } = initialPositions[idx];
          pair.l.position.z = lStart + (targetZL - lStart) * eased;
          pair.r.position.z = rStart + (targetZR - rStart) * eased;
        });

        if (progress >= 1.0) {
          this.scene.onBeforeRenderObservable.remove(observer);
          doorPairs.forEach((pair) => {
            pair.l.position.z = targetZL;
            pair.r.position.z = targetZR;
          });
          resolve();
        }
      });
    });
  }

  /**
   * Smoothly animates the character walking to targetPos while playing the walk animation.
   */
  private animateCharacterWalk(
    controller: CharacterController,
    targetPos: Vector3,
    facingAngle: number,
    durationSec: number
  ): Promise<void> {
    return new Promise((resolve) => {
      const playerMesh = controller.getMesh();
      const startPos = playerMesh.position.clone();
      const startAngle = playerMesh.rotation.y;

      let angleDiff = facingAngle - startAngle;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;

      controller.model.playAnim('walk');

      const startTime = performance.now();
      const durationMs = durationSec * 1000;

      const easeInOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

      const observer = this.scene.onBeforeRenderObservable.add(() => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1.0, elapsed / durationMs);
        const eased = easeInOutQuad(progress);

        playerMesh.position = Vector3.Lerp(startPos, targetPos, eased);
        playerMesh.rotation.y = startAngle + angleDiff * eased;

        controller.dispatchNetworkState();

        if (progress >= 1.0) {
          this.scene.onBeforeRenderObservable.remove(observer);
          playerMesh.position.copyFrom(targetPos);
          playerMesh.rotation.y = facingAngle;
          controller.dispatchNetworkState(true);
          resolve();
        }
      });
    });
  }

  /**
   * Smoothly turns character rotation in-place.
   */
  private animateCharacterTurn(
    controller: CharacterController,
    targetAngle: number,
    durationSec: number
  ): Promise<void> {
    return new Promise((resolve) => {
      const playerMesh = controller.getMesh();
      const startAngle = playerMesh.rotation.y;

      let angleDiff = targetAngle - startAngle;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;

      const startTime = performance.now();
      const durationMs = durationSec * 1000;

      const observer = this.scene.onBeforeRenderObservable.add(() => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1.0, elapsed / durationMs);
        const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;

        playerMesh.rotation.y = startAngle + angleDiff * eased;
        controller.dispatchNetworkState();

        if (progress >= 1.0) {
          this.scene.onBeforeRenderObservable.remove(observer);
          playerMesh.rotation.y = targetAngle;
          controller.dispatchNetworkState(true);
          resolve();
        }
      });
    });
  }

  /**
   * Smooth camera position, radius, alpha and beta transition.
   */
  private animateCameraTo(
    camera: ArcRotateCamera,
    targetLookAt: Vector3,
    targetRadius: number,
    targetAlpha: number,
    targetBeta: number,
    durationSec: number
  ): Promise<void> {
    return new Promise((resolve) => {
      const startLookAt = camera.target.clone();
      const startRadius = camera.radius;
      const startAlpha = camera.alpha;
      const startBeta = camera.beta;

      let alphaDiff = targetAlpha - startAlpha;
      while (alphaDiff < -Math.PI) alphaDiff += Math.PI * 2;
      while (alphaDiff > Math.PI) alphaDiff -= Math.PI * 2;

      const startTime = performance.now();
      const durationMs = durationSec * 1000;

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const observer = this.scene.onBeforeRenderObservable.add(() => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1.0, elapsed / durationMs);
        const eased = easeInOutCubic(progress);

        camera.target = Vector3.Lerp(startLookAt, targetLookAt, eased);
        camera.radius = startRadius + (targetRadius - startRadius) * eased;
        camera.alpha = startAlpha + alphaDiff * eased;
        camera.beta = startBeta + (targetBeta - startBeta) * eased;

        if (progress >= 1.0) {
          this.scene.onBeforeRenderObservable.remove(observer);
          camera.target.copyFrom(targetLookAt);
          camera.radius = targetRadius;
          camera.alpha = targetAlpha;
          camera.beta = targetBeta;
          resolve();
        }
      });
    });
  }

  /**
   * Summons the empty elevator cabin to caller floor with closed doors.
   */
  private animateEmptyCabinTravel(
    startY: number,
    targetY: number,
    durationSec: number
  ): Promise<void> {
    return new Promise((resolve) => {
      const startTime = performance.now();
      const durationMs = durationSec * 1000;
      this.audio.startMotor(durationSec);

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const observer = this.scene.onBeforeRenderObservable.add(() => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1.0, elapsed / durationMs);
        const eased = easeInOutCubic(progress);

        this.cabinRoot.position.y = startY + (targetY - startY) * eased;

        if (progress >= 1.0) {
          this.scene.onBeforeRenderObservable.remove(observer);
          this.cabinRoot.position.y = targetY;
          this.audio.stopMotor();
          resolve();
        }
      });
    });
  }

  /**
   * Smooth vertical elevator travel between floors with physical sensation & live telemetry.
   */
  private animateVerticalTravel(
    startY: number,
    targetY: number,
    toFloor: 1 | 2,
    playerMesh: Mesh,
    camera: ArcRotateCamera,
    controller: CharacterController
  ): Promise<void> {
    return new Promise((resolve) => {
      const startTime = performance.now();
      const durationMs = this.travelDurationSec * 1000;
      this.audio.startMotor(this.travelDurationSec);

      // Quintic ease-in-out: zero initial and final jerk
      const easeInOutQuint = (t: number) =>
        t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;

      const directionPrefix = toFloor === 2 ? '▲ ASCENDING ➔ FLOOR 2' : '▼ DESCENDING ➔ FLOOR 1';

      const observer = this.scene.onBeforeRenderObservable.add(() => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1.0, elapsed / durationMs);
        const eased = easeInOutQuint(progress);

        const currentY = startY + (targetY - startY) * eased;

        // Subtle realistic mechanical micro-vibration during high-speed cruise
        const rumble = Math.sin(elapsed * 0.035) * 0.0025 * Math.sin(progress * Math.PI);

        // Synchronously move cabin, character capsule, and camera
        this.cabinRoot.position.y = currentY;
        playerMesh.position.y = currentY + this.capsuleHalfHeight + rumble;
        camera.target.y = currentY + 1.28 + rumble;

        // Update live in-cabin overhead indicator with progress bar & elevation
        const currentMeters = Math.abs(currentY - startY).toFixed(1);
        const totalMeters = Math.abs(targetY - startY).toFixed(1);
        const telemetrySubtext = `ELEVATION ${currentMeters}m / ${totalMeters}m`;
        this.updateIndicatorText(directionPrefix, telemetrySubtext, progress);

        controller.dispatchNetworkState();

        if (progress >= 1.0) {
          this.scene.onBeforeRenderObservable.remove(observer);
          this.cabinRoot.position.y = targetY;
          playerMesh.position.y = targetY + this.capsuleHalfHeight;
          camera.target.y = targetY + 1.28;
          this.audio.stopMotor();
          controller.dispatchNetworkState(true);
          resolve();
        }
      });
    });
  }

  private showElevatorToast(text: string) {
    const existing = document.getElementById('elevator-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'elevator-toast';
    toast.style.position = 'fixed';
    toast.style.top = '36px';
    toast.style.left = '50%';
    toast.style.transform = 'translateX(-50%)';
    toast.style.padding = '12px 28px';
    toast.style.background = 'rgba(15, 23, 42, 0.94)';
    toast.style.backdropFilter = 'blur(12px)';
    toast.style.border = '1px solid rgba(56, 189, 248, 0.5)';
    toast.style.borderRadius = '9999px';
    toast.style.color = '#F8FAFC';
    toast.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    toast.style.fontSize = '14px';
    toast.style.fontWeight = '600';
    toast.style.letterSpacing = '0.04em';
    toast.style.boxShadow = '0 12px 36px rgba(0, 0, 0, 0.5), 0 0 20px rgba(56, 189, 248, 0.35)';
    toast.style.zIndex = '99999';
    toast.style.transition = 'opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1), transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)';
    toast.style.pointerEvents = 'none';
    toast.innerText = text;

    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-50%) translateY(-10px)';
      setTimeout(() => toast.remove(), 400);
    }, 3500);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((res) => setTimeout(res, ms));
  }

  public getCurrentFloor(): 1 | 2 {
    return this.currentFloor;
  }
}
