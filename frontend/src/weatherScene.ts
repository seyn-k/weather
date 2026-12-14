import * as THREE from "three";

export type WeatherMood = "clear" | "night" | "cloudy" | "rain" | "storm" | "snow";

/** Maps WMO weather codes + day/night flag to a 3D scene mood. */
export function moodFromWeatherCode(code: number, isDay: boolean): WeatherMood {
  if (!isDay && code <= 2) return "night";
  if (code <= 1) return "clear";
  if (code <= 48) return "cloudy";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

interface CloudCluster {
  mesh: THREE.Group;
  speed: number;
  baseY: number;
  bobOffset: number;
}

/**
 * Interactive Three.js background atmosphere that animates sun/moon, stars,
 * drifting 3D clouds, falling rain, swirling snow, and storm lightning.
 */
export class WeatherScene {
  private readonly renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly clock = new THREE.Clock();

  private readonly ambientLight = new THREE.AmbientLight(0xffffff, 0.75);
  private readonly keyLight = new THREE.DirectionalLight(0xfff4d6, 1.3);
  private readonly lightningLight = new THREE.PointLight(0xa5b4fc, 0, 45);

  private readonly sunGroup = new THREE.Group();
  private readonly sunRings: THREE.Mesh[] = [];
  private readonly moonGroup = new THREE.Group();
  private readonly starField: THREE.Points;

  private readonly cloudGroup = new THREE.Group();
  private readonly clouds: CloudCluster[] = [];
  private readonly cloudMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.05,
    flatShading: true,
    transparent: true,
    opacity: 0.82
  });

  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private readonly snowPoints: THREE.Points;
  private readonly snowPositions: Float32Array;
  private readonly bioSpores: THREE.Points;
  private readonly bioPositions: Float32Array;

  private mood: WeatherMood = "clear";
  private pointerX = 0;
  private pointerY = 0;
  private lightningTimer = 2.4;
  private lightningIntensity = 0;
  private rafId = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.camera = new THREE.PerspectiveCamera(55, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 120);
    this.camera.position.set(0, 0, 14);

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance"
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    } catch {
      this.renderer = null;
    }

    this.keyLight.position.set(6, 8, 6);
    this.lightningLight.position.set(-2, 5, -2);
    this.scene.add(this.ambientLight, this.keyLight, this.lightningLight);

    this.buildSun();
    this.buildMoon();
    this.starField = this.buildStarField();
    this.buildClouds();

    const rain = this.buildRain();
    this.rainLines = rain.lines;
    this.rainPositions = rain.positions;

    const snow = this.buildSnow();
    this.snowPoints = snow.points;
    this.snowPositions = snow.positions;

    const bio = this.buildBioSpores();
    this.bioSpores = bio.points;
    this.bioPositions = bio.positions;

    this.scene.add(
      this.sunGroup,
      this.moonGroup,
      this.starField,
      this.cloudGroup,
      this.rainLines,
      this.snowPoints,
      this.bioSpores
    );
    this.applyMoodVisuals();

    window.addEventListener("resize", this.handleResize);
    window.addEventListener("pointermove", this.handlePointerMove);

    if (this.renderer) {
      this.animate();
    }
  }

  private buildSun(): void {
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.35, 2),
      new THREE.MeshBasicMaterial({ color: 0xfde047 })
    );
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(1.85, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.22 })
    );

    const ringGeoA = new THREE.TorusGeometry(2.3, 0.035, 10, 48);
    const ringMatA = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.45 });
    const ringA = new THREE.Mesh(ringGeoA, ringMatA);
    ringA.rotation.x = 0.6;

    const ringGeoB = new THREE.TorusGeometry(2.75, 0.025, 10, 48);
    const ringMatB = new THREE.MeshBasicMaterial({ color: 0xfdba74, transparent: true, opacity: 0.3 });
    const ringB = new THREE.Mesh(ringGeoB, ringMatB);
    ringB.rotation.y = 0.8;

    this.sunRings.push(ringA, ringB);
    this.sunGroup.add(core, halo, ringA, ringB);
    this.sunGroup.position.set(6.2, 3.6, -5);
  }

  private buildMoon(): void {
    const moon = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.05, 2),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.9, flatShading: true })
    );
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.16 })
    );
    this.moonGroup.add(moon, glow);
    this.moonGroup.position.set(6.0, 3.6, -5);
  }

  private buildStarField(): THREE.Points {
    const count = 280;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 40;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 24;
      positions[i * 3 + 2] = -6 - Math.random() * 14;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.11, transparent: true, opacity: 0.85 })
    );
  }

  private buildClouds(): void {
    const puffGeo = new THREE.DodecahedronGeometry(1, 1);
    for (let i = 0; i < 8; i += 1) {
      const cluster = new THREE.Group();
      const puffCount = 3 + (i % 3);
      for (let p = 0; p < puffCount; p += 1) {
        const puff = new THREE.Mesh(puffGeo, this.cloudMaterial);
        puff.position.set((p - 1) * 0.95, Math.sin(p) * 0.25, (p % 2) * 0.25);
        const scale = 0.72 + ((i + p) % 3) * 0.22;
        puff.scale.set(scale * 1.25, scale * 0.75, scale * 0.85);
        cluster.add(puff);
      }

      const baseY = 1.4 + (i % 4) * 1.15 - (i > 4 ? 2.8 : 0);
      cluster.position.set(-16 + i * 4.6, baseY, -2 - (i % 3) * 2.4);
      this.cloudGroup.add(cluster);
      this.clouds.push({
        mesh: cluster,
        speed: 0.35 + (i % 4) * 0.14,
        baseY,
        bobOffset: i * 1.1
      });
    }
  }

  private buildRain(): { lines: THREE.LineSegments; positions: Float32Array } {
    const drops = 340;
    const positions = new Float32Array(drops * 6);
    for (let i = 0; i < drops; i += 1) {
      const x = (Math.random() - 0.5) * 28;
      const y = (Math.random() - 0.5) * 20;
      const z = (Math.random() - 0.5) * 10;
      const idx = i * 6;
      positions[idx] = x;
      positions[idx + 1] = y;
      positions[idx + 2] = z;
      positions[idx + 3] = x - 0.14;
      positions[idx + 4] = y - 0.7;
      positions[idx + 5] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const lines = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.52 })
    );
    return { lines, positions };
  }

  private buildBioSpores(): { points: THREE.Points; positions: Float32Array } {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 24;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 14;
      positions[i * 3 + 2] = -2 + Math.random() * 7;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0x6ee7b7, size: 0.11, transparent: true, opacity: 0.55 })
    );
    return { points, positions };
  }

  private buildSnow(): { points: THREE.Points; positions: Float32Array } {
    const flakes = 320;
    const positions = new Float32Array(flakes * 3);
    for (let i = 0; i < flakes; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 26;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 18;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 10;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xf8fafc, size: 0.16, transparent: true, opacity: 0.85 })
    );
    return { points, positions };
  }

  setWeather(weatherCode: number, isDay: boolean): void {
    const nextMood = moodFromWeatherCode(weatherCode, isDay);
    if (nextMood !== this.mood) {
      this.mood = nextMood;
      this.applyMoodVisuals();
    }
  }

  private applyMoodVisuals(): void {
    this.sunGroup.visible = this.mood === "clear";
    this.moonGroup.visible = this.mood === "night";
    this.starField.visible = this.mood === "night";
    this.rainLines.visible = this.mood === "rain" || this.mood === "storm";
    this.snowPoints.visible = this.mood === "snow";
    this.cloudGroup.visible = true;

    if (this.mood === "clear") {
      this.cloudMaterial.color.setHex(0xffffff);
      this.cloudMaterial.opacity = 0.52;
      this.ambientLight.intensity = 0.9;
    } else if (this.mood === "night") {
      this.cloudMaterial.color.setHex(0x334155);
      this.cloudMaterial.opacity = 0.45;
      this.ambientLight.intensity = 0.45;
    } else if (this.mood === "cloudy") {
      this.cloudMaterial.color.setHex(0xcbd5e1);
      this.cloudMaterial.opacity = 0.82;
      this.ambientLight.intensity = 0.72;
    } else if (this.mood === "rain") {
      this.cloudMaterial.color.setHex(0x475569);
      this.cloudMaterial.opacity = 0.88;
      this.ambientLight.intensity = 0.55;
    } else if (this.mood === "storm") {
      this.cloudMaterial.color.setHex(0x1e293b);
      this.cloudMaterial.opacity = 0.94;
      this.ambientLight.intensity = 0.35;
    } else if (this.mood === "snow") {
      this.cloudMaterial.color.setHex(0xe2e8f0);
      this.cloudMaterial.opacity = 0.72;
      this.ambientLight.intensity = 0.85;
    }
  }

  private handleResize = (): void => {
    if (!this.renderer) return;
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private handlePointerMove = (event: PointerEvent): void => {
    this.pointerX = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 1.4;
    this.pointerY = -(event.clientY / Math.max(1, window.innerHeight) - 0.5) * 0.9;
  };

  private animate = (): void => {
    if (this.disposed || !this.renderer) return;
    this.rafId = window.requestAnimationFrame(this.animate);

    const delta = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    // Gentle camera parallax
    this.camera.position.x += (this.pointerX - this.camera.position.x) * 0.04;
    this.camera.position.y += (this.pointerY - this.camera.position.y) * 0.04;
    this.camera.lookAt(0, 0, 0);

    // Sun & moon rotations
    if (this.sunGroup.visible) {
      this.sunGroup.rotation.y += delta * 0.15;
      this.sunRings[0].rotation.z += delta * 0.45;
      this.sunRings[1].rotation.z -= delta * 0.32;
    }
    if (this.moonGroup.visible) {
      this.moonGroup.rotation.y += delta * 0.08;
      this.starField.rotation.z += delta * 0.015;
    }

    // Drift 3D clouds
    const speedScale = this.mood === "storm" ? 2.2 : this.mood === "rain" ? 1.5 : 1.0;
    for (const cloud of this.clouds) {
      cloud.mesh.position.x += cloud.speed * speedScale * delta;
      cloud.mesh.position.y = cloud.baseY + Math.sin(elapsed * 0.7 + cloud.bobOffset) * 0.16;
      if (cloud.mesh.position.x > 18) {
        cloud.mesh.position.x = -18;
      }
    }

    // Rain animation
    if (this.rainLines.visible) {
      const speedY = this.mood === "storm" ? 22 : 16;
      const speedX = this.mood === "storm" ? -4.5 : -2.4;
      for (let i = 0; i < this.rainPositions.length; i += 6) {
        this.rainPositions[i] += speedX * delta;
        this.rainPositions[i + 1] -= speedY * delta;
        if (this.rainPositions[i + 1] < -10) {
          this.rainPositions[i] = (Math.random() - 0.5) * 28;
          this.rainPositions[i + 1] = 10 + Math.random() * 4;
        }
        this.rainPositions[i + 3] = this.rainPositions[i] + speedX * 0.045;
        this.rainPositions[i + 4] = this.rainPositions[i + 1] - 0.75;
      }
      this.rainLines.geometry.attributes.position.needsUpdate = true;
    }

    // Snow animation
    if (this.snowPoints.visible) {
      for (let i = 0; i < this.snowPositions.length; i += 3) {
        this.snowPositions[i + 1] -= 2.1 * delta;
        this.snowPositions[i] += Math.sin(elapsed * 1.4 + i) * 0.45 * delta;
        if (this.snowPositions[i + 1] < -9) {
          this.snowPositions[i + 1] = 9 + Math.random() * 3;
          this.snowPositions[i] = (Math.random() - 0.5) * 26;
        }
      }
      this.snowPoints.geometry.attributes.position.needsUpdate = true;
    }

    // Bioluminescent floating spores
    for (let i = 0; i < this.bioPositions.length; i += 3) {
      this.bioPositions[i + 1] += (0.28 + (i % 3) * 0.08) * delta;
      this.bioPositions[i] += Math.sin(elapsed * 0.9 + i) * 0.25 * delta;
      if (this.bioPositions[i + 1] > 7.5) {
        this.bioPositions[i + 1] = -7.5;
        this.bioPositions[i] = (Math.random() - 0.5) * 24;
      }
    }
    this.bioSpores.geometry.attributes.position.needsUpdate = true;

    // Lightning flashes during storms
    if (this.mood === "storm") {
      this.lightningTimer -= delta;
      if (this.lightningTimer <= 0) {
        this.lightningIntensity = 18;
        this.lightningLight.position.x = (Math.random() - 0.5) * 12;
        this.lightningTimer = 2.2 + Math.random() * 3.8;
      }
    }
    this.lightningIntensity = Math.max(0, this.lightningIntensity - delta * 45);
    this.lightningLight.intensity = this.lightningIntensity;

    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("pointermove", this.handlePointerMove);
    this.renderer?.dispose();
  }
}
