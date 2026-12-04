let scene, camera, renderer, controls, globeGroup;
let voosCache = [];
let vooSelecionado = null;
let rotasMeshes = [];
let avioesAnimados = [];

const GLOBE_RADIUS = 5;

function initThree() {
  const container = document.getElementById('canvas-container');
  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.set(0, 3, 15);

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(window.devicePixelRatio);
  container.appendChild(renderer.domElement);

  controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 7.5;
  controls.maxDistance = 25;

  // Iluminação espacial
  const ambientLight = new THREE.AmbientLight(0x334155, 1.5);
  scene.add(ambientLight);

  const dirLight = new THREE.DirectionalLight(0x38bdf8, 2);
  dirLight.position.set(10, 10, 10);
  scene.add(dirLight);

  globeGroup = new THREE.Group();
  scene.add(globeGroup);

  // Esfera Principal (Globo)
  const sphereGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 64, 64);
  const sphereMat = new THREE.MeshPhongMaterial({
    color: 0x091326,
    emissive: 0x040b18,
    specular: 0x1e3a8a,
    shininess: 25,
  });
  const earth = new THREE.Mesh(sphereGeo, sphereMat);
  globeGroup.add(earth);

  // Malha Geodésica Wireframe
  const wireGeo = new THREE.SphereGeometry(GLOBE_RADIUS + 0.03, 32, 32);
  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x1d4ed8,
    wireframe: true,
    transparent: true,
    opacity: 0.16,
  });
  globeGroup.add(new THREE.Mesh(wireGeo, wireMat));

  // Atmosfera Glow
  const atmoGeo = new THREE.SphereGeometry(GLOBE_RADIUS + 0.35, 64, 64);
  const atmoMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.07,
    side: THREE.BackSide,
  });
  globeGroup.add(new THREE.Mesh(atmoGeo, atmoMat));

  // Campo de Estrelas
  const starsGeo = new THREE.BufferGeometry();
  const starCount = 1500;
  const posArray = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount * 3; i++) {
    posArray[i] = (Math.random() - 0.5) * 120;
  }
  starsGeo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
  const starsMat = new THREE.PointsMaterial({ size: 0.12, color: 0x94a3b8 });
  scene.add(new THREE.Points(starsGeo, starsMat));

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  animate();
}

function latLonToVector3(lat, lon, radius) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  const x = -(radius * Math.sin(phi) * Math.cos(theta));
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

function desenharRotas3D(voos) {
  rotasMeshes.forEach(m => globeGroup.remove(m));
  rotasMeshes = [];
  avioesAnimados = [];

  voos.forEach(voo => {
    const start = latLonToVector3(voo.lat_origem, voo.lon_origem, GLOBE_RADIUS);
    const end = latLonToVector3(voo.lat_destino, voo.lon_destino, GLOBE_RADIUS);

    const isSelected = vooSelecionado && vooSelecionado.id === voo.id;
    const cor = !voo.ativo ? 0xef4444 : isSelected ? 0xfacc15 : 0x38bdf8;

    // Marcadores de Aeroporto
    [start, end].forEach(pt => {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(isSelected ? 0.13 : 0.08, 16, 16),
        new THREE.MeshBasicMaterial({ color: cor })
      );
      dot.position.copy(pt);
      globeGroup.add(dot);
      rotasMeshes.push(dot);
    });

    // Arco Bézier orbital
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const dist = start.distanceTo(end);
    mid.normalize().multiplyScalar(GLOBE_RADIUS + dist * 0.35);

    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const points = curve.getPoints(60);
    const lineGeo = new THREE.BufferGeometry().setFromPoints(points);
    const lineMat = new THREE.LineBasicMaterial({
      color: cor,
      transparent: true,
      opacity: isSelected ? 1.0 : 0.45,
    });
    const arcLine = new THREE.Line(lineGeo, lineMat);
    globeGroup.add(arcLine);
    rotasMeshes.push(arcLine);

    // Aeronave (pulso luminoso percorrendo o arco)
    const planeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(isSelected ? 0.11 : 0.07, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    globeGroup.add(planeMesh);
    rotasMeshes.push(planeMesh);
    avioesAnimados.push({ mesh: planeMesh, curve, t: Math.random(), speed: isSelected ? 0.006 : 0.003 });
  });
}

function animate() {
  requestAnimationFrame(animate);
  if (!vooSelecionado) {
    globeGroup.rotation.y += 0.0018;
  }
  avioesAnimados.forEach(item => {
    item.t = (item.t + item.speed) % 1;
    item.mesh.position.copy(item.curve.getPoint(item.t));
  });
  controls.update();
  renderer.render(scene, camera);
}

async function carregarDados() {
  const [resVoos, resReservas] = await Promise.all([
    fetch('/api/voos'),
    fetch('/api/reservas')
  ]);
  voosCache = await resVoos.json();
  const reservas = await resReservas.json();

  document.getElementById('stat-voos').textContent = voosCache.length;
  document.getElementById('stat-reservas').textContent = reservas.length;
  document.getElementById('count-res').textContent = reservas.length;

  renderizarVoos(voosCache);
  renderizarReservas(reservas);
  desenharRotas3D(voosCache);
}

function renderizarVoos(voos) {
  const container = document.getElementById('lista-voos');
  container.innerHTML = '';

  voos.forEach(v => {
    const card = document.createElement('div');
    card.className = 'flight-card' + (vooSelecionado && vooSelecionado.id === v.id ? ' active' : '');
    card.innerHTML = `
      <div class="flight-top">
        <span>VOO ${v.codigo}</span>
        <span>R$ ${v.preco.toFixed(2)}</span>
      </div>
      <div class="flight-route">${v.origem} → ${v.destino}</div>
      <div class="flight-meta">
        <span>${v.data_partida}</span>
        <span>Assentos: <strong>${v.assentos_disponiveis}</strong> ${!v.ativo ? '<span class="badge-inactive">INATIVO</span>' : ''}</span>
      </div>
    `;
    card.onclick = () => selecionarVoo(v);
    container.appendChild(card);
  });
}

function selecionarVoo(voo) {
  vooSelecionado = voo;
  document.getElementById('voo-selecionado-info').innerHTML = `
    <strong>${voo.codigo}</strong>: ${voo.origem} → ${voo.destino}<br/>
    <small>Partida: ${voo.data_partida} | Valor: R$ ${voo.preco.toFixed(2)}</small>
  `;
  renderizarVoos(voosCache);
  desenharRotas3D(voosCache);
}

function renderizarReservas(reservas) {
  const container = document.getElementById('lista-reservas');
  container.innerHTML = '';

  reservas.forEach(r => {
    const div = document.createElement('div');
    div.className = 'booking-item';
    div.innerHTML = `
      <div>
        <div class="loc-code">#${r.codigo_localizador}</div>
        <div>${r.nome_passageiro}</div>
        <small style="color:#94a3b8">Doc: ${r.documento} | Voo ID: ${r.voo_id}</small>
      </div>
      <button class="btn-cancel" onclick="cancelarReserva('${r.codigo_localizador}')">Cancelar</button>
    `;
    container.appendChild(div);
  });
}

document.getElementById('form-compra').addEventListener('submit', async (e) => {
  e.preventDefault();
  const feedback = document.getElementById('feedback-msg');

  if (!vooSelecionado) {
    feedback.style.color = '#f87171';
    feedback.textContent = 'Selecione um voo na lista à esquerda primeiro.';
    return;
  }

  const payload = {
    voo_id: vooSelecionado.id,
    nome_passageiro: document.getElementById('input-nome').value,
    documento: document.getElementById('input-doc').value,
  };

  const resp = await fetch('/api/reservas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await resp.json();
  if (resp.ok) {
    feedback.style.color = '#4ade80';
    feedback.textContent = `Bilhete emitido! Localizador: ${data.codigo_localizador}`;
    document.getElementById('input-nome').value = '';
    document.getElementById('input-doc').value = '';
    await carregarDados();
  } else {
    feedback.style.color = '#f87171';
    feedback.textContent = data.erro || 'Erro ao emitir bilhete.';
  }
});

async function cancelarReserva(localizador) {
  await fetch(`/api/reservas/${localizador}`, { method: 'DELETE' });
  await carregarDados();
}

initThree();
carregarDados();
