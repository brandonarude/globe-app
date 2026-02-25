import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import tzlookup from 'https://esm.sh/tz-lookup@6.1.25';

// Setup Scene, Camera, Renderer
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 0, 3);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
// Important for realistic lighting
renderer.useLegacyLights = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
container.appendChild(renderer.domElement);

// Controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.enablePan = false;
controls.minDistance = 1.2;
controls.maxDistance = 10;

// Lighting (Sunlight)
const ambientLight = new THREE.AmbientLight(0x111122, 0.2); // subtle blueish dark side
scene.add(ambientLight);

const sunLight = new THREE.DirectionalLight(0xffffff, 3.5);
scene.add(sunLight);

// Earth Group
const earthGroup = new THREE.Group();
scene.add(earthGroup);

// Earth Geometry & Material
const radius = 1;
const segments = 64;
const geometry = new THREE.SphereGeometry(radius, segments, segments);

const textureLoader = new THREE.TextureLoader();

// High res textures from three-globe
const mapUrl = 'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg';
const specUrl = 'https://unpkg.com/three-globe/example/img/earth-water.png';
const bumpUrl = 'https://unpkg.com/three-globe/example/img/earth-topology.png';
// Cloud map for extra realism (optional but nice)
const cloudsUrl = 'https://unpkg.com/three-globe/example/img/earth-clouds10k.png';

const material = new THREE.MeshPhongMaterial({
    map: textureLoader.load(mapUrl),
    bumpMap: textureLoader.load(bumpUrl),
    bumpScale: 0.015,
    specularMap: textureLoader.load(specUrl),
    specular: new THREE.Color('grey'),
    shininess: 35
});

const earth = new THREE.Mesh(geometry, material);
// Rotate earth so prime meridian is generally facing forward or right
earth.rotation.y = -Math.PI / 2;
earthGroup.add(earth);

// Add Clouds
const cloudGeometry = new THREE.SphereGeometry(radius + 0.005, segments, segments);
const cloudMaterial = new THREE.MeshPhongMaterial({
    map: textureLoader.load(cloudsUrl),
    transparent: true,
    opacity: 0.6,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
});
const clouds = new THREE.Mesh(cloudGeometry, cloudMaterial);
earthGroup.add(clouds);

// Update sun position based on real time
function updateSunPosition() {
    const now = new Date();
    // Calculate subsolar point
    const start = new Date(now.getFullYear(), 0, 0);
    const diff = now - start;
    const oneDay = 1000 * 60 * 60 * 24;
    const dayOfYear = Math.floor(diff / oneDay);

    // Axial tilt of Earth is approx 23.44 degrees
    const declination = 23.44 * Math.sin((2 * Math.PI / 365.24) * (dayOfYear - 81)) * (Math.PI / 180);

    // Sun hour angle
    const utcHours = now.getUTCHours();
    const utcMinutes = now.getUTCMinutes();
    const utcSeconds = now.getUTCSeconds();
    const timeInHours = utcHours + utcMinutes / 60 + utcSeconds / 3600;

    // Sun longitude relative to prime meridian
    // At UTC 12:00, Sun is mostly at Longitude 0 
    const sunLon = (12 - timeInHours) * (Math.PI / 12);

    const phi = Math.PI / 2 - declination;
    const theta = sunLon;

    // Convert to Cartesian
    const sunDistance = 100;
    sunLight.position.set(
        sunDistance * Math.sin(phi) * Math.sin(theta),
        sunDistance * Math.cos(phi),
        sunDistance * Math.sin(phi) * Math.cos(theta)
    );
}

updateSunPosition();
// Update sun position every minute to cover "within last 5 minutes" requirement
setInterval(updateSunPosition, 60000);

// Raycaster for clicking
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

// UI Elements
const popup = document.getElementById('time-popup');
const tzLabel = document.getElementById('tz-label');
const timeDisplay = document.getElementById('time-display');
const dateDisplay = document.getElementById('date-display');
const coordsDisplay = document.getElementById('coords-display');

let currentTz = null;
let timeUpdateInterval = null;

function updateTimeDisplay() {
    if (!currentTz) return;
    const now = new Date();

    try {
        const timeStr = new Intl.DateTimeFormat('en-US', {
            timeZone: currentTz,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true
        }).format(now);

        const dateStr = new Intl.DateTimeFormat('en-US', {
            timeZone: currentTz,
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric'
        }).format(now);

        timeDisplay.innerText = timeStr;
        dateDisplay.innerText = dateStr;
    } catch (e) {
        console.error("Error formatting time for tz:", currentTz, e);
        timeDisplay.innerText = "Error";
    }
}

let isDragging = false;
let startX, startY;

window.addEventListener('mousedown', (e) => {
    isDragging = false;
    startX = e.clientX;
    startY = e.clientY;
});

window.addEventListener('mousemove', (e) => {
    if (Math.abs(e.clientX - startX) > 3 || Math.abs(e.clientY - startY) > 3) {
        isDragging = true;
    }
});

window.addEventListener('mouseup', (event) => {
    if (isDragging) return; // Don't trigger click on long drag

    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

    // Raycast only against the earth mesh (ignore clouds)
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObject(earth);

    if (intersects.length > 0) {
        // Find the UV coords on the sphere to accurately get lat/lon despite rotation
        const intersect = intersects[0];
        const uv = intersect.uv;

        // UV maps: u=0..1 (longitude -180 to 180), v=0..1 (latitude -90 to 90)
        // Adjust based on earth rotation. We rotated y by -Math.PI/2 earlier
        const lat = (uv.y - 0.5) * 180;
        let lon = (uv.x - 0.5) * 360;

        // Find timezone
        try {
            const tz = tzlookup(lat, lon);
            currentTz = tz;

            // Update UI
            tzLabel.innerText = tz.replace(/_/g, ' ');
            coordsDisplay.innerText = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;

            updateTimeDisplay();

            // Positioning the popup
            popup.style.left = `${event.clientX}px`;
            popup.style.top = `${event.clientY}px`;
            popup.classList.remove('hidden');

            if (timeUpdateInterval) clearInterval(timeUpdateInterval);
            timeUpdateInterval = setInterval(updateTimeDisplay, 1000);

        } catch (e) {
            console.error("TZ Lookup failed:", e);
            popup.classList.add('hidden');
            currentTz = null;
        }
    } else {
        // Clicked outside earth
        popup.classList.add('hidden');
        if (timeUpdateInterval) {
            clearInterval(timeUpdateInterval);
            currentTz = null;
        }
    }
});

// Responsive
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// Animation Loop
function animate() {
    requestAnimationFrame(animate);

    // Slowly rotate clouds
    clouds.rotation.y += 0.0005;

    controls.update();
    renderer.render(scene, camera);
}

animate();
