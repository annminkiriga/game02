//-----------------------------------------------------------
// game.js  ゲーム本体ロジック（■前半）
//-----------------------------------------------------------

const STEP_TIME = 30000; // 30秒
let speedUpTimer = STEP_TIME; // ★ 追加
let nextSpeedDownThreshold = 30; // ★ 追加

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const startButton = document.getElementById("startButton");

let gameRunning = false;

// ★ セッション管理ID（再スタート時の残留ループ対策）
let gameSessionId = 0;

const pointRadius = 8;

const BASE_SCROLL_SPEED = 0.5; // 初期基準
let scrollSpeed = BASE_SCROLL_SPEED;
const lineSpeed = 8;
const spawnInterval = 1200;

let elapsedTime = 0; // ms ★ここ
let prevFinalStep = 0; // ★ 前フレームのスクロール段階

// ★ 星生成最小距離
const STAR_POINT_MIN_DIST = 40;
const STAR_SAFE_MARGIN_X = 80; // ★ これ追加

// ★ 星生成ディレイ制御
let starSpawnUnlocked = false;
let starSpawnDelay = 0;
let starSpawnUnlockTimer = 0;

const gaugeMax = 100;
let gauge = gaugeMax;
let score = 0;
let starScore = 0;

// ★ 追加：必殺技（リミットゲージ）用
let limitGauge = 0;
const LIMIT_GAUGE_MAX = 5000; // ★ 修正：満タンに必要なスコアを 5000 に変更
let isSpecialEffect = false;  // 演出中かどうかのフラグ

// ★ 新しいSEの読み込み
const change01 = new Audio("sounds/change01.mp3");

let points = [];
let activeLine = null;
let fixedLines = [];
let currentPoint = null;
let lastSpawn = 0;
let lastTime = 0;

let flowingStar = null;
let flowingCooldown = 0;
let scrollingStars = [];

let caughtStars = [];
let arrivalParticles = [];

let speedControlReady = false;
let speedDownSETimer = -1; // ms（-1 = 未予約）

let targetStep = 0;

let speedLevel = 0;
let lastSpeedUpTime = 0;

// ★ オーディオ読み込み
const stageBGM = new Audio("sounds/stagebgm.mp3");
stageBGM.loop = true;

const get01 = new Audio("sounds/get01.mp3");
const get02 = new Audio("sounds/get02.mp3");
const get03 = new Audio("sounds/get03.mp3");
const down01 = new Audio("sounds/down01.mp3");

startButton.onclick = () => {
    // コンテナごと非表示にする
    document.getElementById("uiContainer").style.display = "none";
    restartGame();
};

function restartGame() {
    gameSessionId++;                  // ★ ここで更新
    const mySession = gameSessionId;  // ★ この再生専用ID

    // ★ BGM再生
    stageBGM.currentTime = 0;
    stageBGM.play();

    gameRunning = true;
    points = [];
    fixedLines = [];
    activeLine = null;                // ★ 念のため明示

    gauge = gaugeMax;
    score = 0;
    starScore = 0;

// ★ ここに追加！
    limitGauge = 0;

    nextSpeedDownThreshold = 30; // 30に戻す
    speedDownSETimer = -1;       // 予約をクリア（★これが-1でないと開始時に鳴る）

    speedLevel = 0;
    speedUpTimer = STEP_TIME; 
    scrollSpeed = BASE_SCROLL_SPEED;

    caughtStars = [];
    arrivalParticles = [];

    currentPoint = {
        x: canvas.width / 2,
        y: canvas.height * 0.25,
        used: true
    };
    points.push(currentPoint);

    scrollingStars = [];

    flowingStar = null;
    flowingCooldown = 5000;

    // ★ 星生成解禁初期化
    starSpawnUnlocked = false;
    starSpawnUnlockTimer = 3000; // 3秒後に解禁
    starSpawnDelay = 0;

    lastSpawn = 0;
    lastTime = performance.now();

// ★ 速度初期化
speedLevel = 0;
speedUpTimer = STEP_TIME;     // 追加：次の加速まで30秒からスタート
nextSpeedDownThreshold = 30; // 追加：次の減速目標は星30個
speedDownSETimer = -1;       // 追加：減速予約をリセット
scrollSpeed = BASE_SCROLL_SPEED; // 速度も初期値に戻す

    // ★ セッション対応ループ起動
    requestAnimationFrame(time => gameLoopWrapper(time, mySession));
}

function spawnPoint() {
    let x, y;
    let safe = false;
    let tries = 0;

    while (!safe && tries < 10) {
        x = Math.random() * (canvas.width - 40) + 20;
        y = -20;

        safe = true;
        for (let s of scrollingStars) {
            if (Math.hypot(s.x - x, s.y - y) <
                s.size + pointRadius + STAR_POINT_MIN_DIST) {
                safe = false;
                break;
            }
        }

        tries++;
    }

    if (!safe) return;

    points.push({
        x,
        y,
        used: false
    });
}

function spawnScrollingStar() {
    let scale = 1;
    let value = 1;
    const r = Math.random();

    if (r < 0.10) {
        scale = 2.0;
        value = 5;
    } else if (r < 0.30) {
        scale = 1.5;
        value = 3;
    }

const size = 16 * scale;

let x, y;
let safe = false;
let tries = 0;

while (!safe && tries < 10) {
    // ★ 中央寄りX生成
    const minX = STAR_SAFE_MARGIN_X + size;
    const maxX = canvas.width - STAR_SAFE_MARGIN_X - size;

    x = Math.random() * (maxX - minX) + minX;
    y = -20;

    safe = true;
    for (let p of points) {
        if (Math.hypot(p.x - x, p.y - y) <
            size + pointRadius + STAR_POINT_MIN_DIST) {
            safe = false;
            break;
        }
    }
    tries++;
}

    if (!safe) return;

    scrollingStars.push({
        x,
        y,
        size,
        scale,
        value
    });
}

function spawnFlowingStar() {
    if (flowingStar != null) return;

    const yStart = Math.random() * canvas.height * 0.25;
    const isLeft = Math.random() < 0.5;

    const xStart = isLeft ? 0 : canvas.width;
    const angle = isLeft
        ? Math.random() * (Math.PI / 6) + Math.PI / 6
        : Math.random() * (Math.PI / 6) + 2 * Math.PI / 3;

    const speed = lineSpeed * 0.4;

    flowingStar = {
        x: xStart,
        y: yStart,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 16
    };
}

function spawnArrivalParticles(x, y, n = 10) {
    for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 1 + Math.random() * 2;
        arrivalParticles.push({
            x, y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            life: 30
        });
    }
}

function updateArrivalParticles() {
    for (let i = arrivalParticles.length - 1; i >= 0; i--) {
        const p = arrivalParticles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.05;
        p.life--;
        if (p.life <= 0) arrivalParticles.splice(i, 1);
    }
}

function distancePointToLine(px, py, x1, y1, x2, y2) {
    const A = px - x1;
    const B = py - y1;
    const C = x2 - x1;
    const D = y2 - y1;

    const dot = A * C + B * D;
    const len_sq = C * C + D * D;
    let param = -1;
    if (len_sq !== 0) param = dot / len_sq;

    let xx, yy;

    if (param < 0) {
        xx = x1;
        yy = y1;
    } else if (param > 1) {
        xx = x2;
        yy = y2;
    } else {
        xx = x1 + param * C;
        yy = y1 + param * D;
    }

    return Math.hypot(px - xx, py - yy);
}

// --- 入力処理を共通化 ---
function handleInput(clientX, clientY) {
    if (!gameRunning || activeLine) return;

const rect = canvas.getBoundingClientRect();
    
    // 表示サイズと内部解像度(480x720)の比率を計算
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    // 比率を掛けて、内部座標に正しく変換
    const mx = (clientX - rect.left) * scaleX;
    const my = (clientY - rect.top) * scaleY;

    // 左下ゲージの必殺技判定
    if (limitGauge >= LIMIT_GAUGE_MAX && mx < 80 && my > canvas.height - 100) {
        startSpecialStarBurst();
        return;
    }

    let nearest = null;
    let minDist = 99999;

    for (let p of points) {
        if (p.used) continue;
        const d = Math.hypot(p.x - mx, p.y - my);
        // タッチ操作を考慮して判定を少し広め(50)に設定
        if (d < minDist && d < 50) {
            nearest = p;
            minDist = d;
        }
    }

    if (!nearest) return;

    activeLine = {
        start: currentPoint,
        target: nearest,
        progress: 0
    };
}

// マウスクリック
canvas.addEventListener("click", e => {
    handleInput(e.clientX, e.clientY);
});

// タッチ操作（スマホ用）
canvas.addEventListener("touchstart", e => {
    // 画面のスクロールやズームを防止
    if (e.cancelable) e.preventDefault();
    const touch = e.touches[0];
    handleInput(touch.clientX, touch.clientY);
}, { passive: false });

// ---- 交差判定 ----
function segmentIntersect(Ax,Ay,Bx,By,Cx,Cy,Dx,Dy) {
    const r_x = Bx - Ax, r_y = By - Ay;
    const s_x = Dx - Cx, s_y = Dy - Cy;
    const denom = r_x * s_y - r_y * s_x;
    if (Math.abs(denom) < 1e-9) return null;

    const t = ((Cx - Ax) * s_y - (Cy - Ay) * s_x) / denom;
    const u = ((Cx - Ax) * r_y - (Cy - Ay) * r_x) / denom;

    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
        const ix = Ax + t * r_x;
        const iy = Ay + t * r_y;
        return { x: ix, y: iy, t1: t, t2: u };
    }
    return null;
}

function approxEqual(a,b,eps=1e-6){ return Math.abs(a-b) <= eps; }
function pointKey(x,y){ return x.toFixed(6)+','+y.toFixed(6); }

function pointInPolygon(px, py, poly) {
    let inside = false;
    for (let i=0,j=poly.length-1;i<poly.length;j=i++) {
        const xi=poly[i].x, yi=poly[i].y;
        const xj=poly[j].x, yj=poly[j].y;
        const intersect = ((yi>py)!==(yj>py)) &&
            (px < (xj-xi)*(py-yi)/(yj-yi)+xi);
        if (intersect) inside=!inside;
    }
    return inside;
}

function polygonIsSimple(poly){
    const n = poly.length;
    for (let i=0;i<n;i++){
        const a1=poly[i], a2=poly[(i+1)%n];
        for (let j=i+1;j<n;j++){
            if(Math.abs(i-j)<=1 || (i===0 && j===n-1) || (j===0 && i===n-1)) continue;
            const b1=poly[j], b2=poly[(j+1)%n];
            if(segmentIntersect(a1.x,a1.y,a2.x,a2.y,b1.x,b1.y,b2.x,b2.y)) return false;
        }
    }
    return true;
}

function findAllSimpleCycles(nodes, adj) {
    const N = nodes.length;
    const cycles = new Set();
    const results = [];

    function normalizeCycle(coords) {
        const n = coords.length;
        let best = null;
        const toStr = arr =>
            arr.map(p => p.x.toFixed(6) + ',' + p.y.toFixed(6)).join('|');

        for (let rot = 0; rot < n; rot++) {
            const arr = [];
            for (let k = 0; k < n; k++) arr.push(coords[(rot + k) % n]);
            const s = toStr(arr);
            if (best === null || s < best) best = s;

            const rev = [];
            for (let k = 0; k < n; k++) rev.push(coords[(rot - k + n) % n]);
            const sr = toStr(rev);
            if (sr < best) best = sr;
        }
        return best;
    }

    for (let start = 0; start < N; start++) {
        const startId = start;
        const visited = new Array(N).fill(false);
        const stack = [];

        function dfs(current) {
            visited[current] = true;
            stack.push(current);

            for (const nb of adj[current]) {
                if (stack.length > 8) continue;

                if (nb === startId && stack.length >= 3) {
                    const coords = stack.map(id => nodes[id]);
                    if (!polygonIsSimple(coords)) continue;

                    const norm = normalizeCycle(coords);
                    if (!cycles.has(norm)) {
                        cycles.add(norm);
                        results.push(coords.slice());
                    }
                } else if (nb > startId && !visited[nb]) {
                    dfs(nb);
                }
            }

            stack.pop();
            visited[current] = false;
        }

        dfs(startId);
    }

    return results;
}

//-----------------------------------------------------------
// ■game.js後半ポリゴン検出して☆捕獲
//-----------------------------------------------------------
function processPolygonsAfterAddingSegment(){

    const segs = fixedLines.map(s => ({
        ax: s.start.x,
        ay: s.start.y,
        bx: s.end.x,
        by: s.end.y
    }));

    const pointsOnSeg = segs.map(() => []);
    for(let i=0;i<segs.length;i++){
        pointsOnSeg[i].push({x:segs[i].ax,y:segs[i].ay,t:0});
        pointsOnSeg[i].push({x:segs[i].bx,y:segs[i].by,t:1});
    }

    for(let i=0;i<segs.length;i++){
        for(let j=i+1;j<segs.length;j++){
            const res = segmentIntersect(
                segs[i].ax,segs[i].ay,segs[i].bx,segs[i].by,
                segs[j].ax,segs[j].ay,segs[j].bx,segs[j].by
            );
            if(res){
                pointsOnSeg[i].push({x:res.x,y:res.y,t:res.t1});
                pointsOnSeg[j].push({x:res.x,y:res.y,t:res.t2});
            }
        }
    }

    const nodeIndex = new Map();
    const nodes = [];

    const addNode = (x,y)=>{
        const k = pointKey(x,y);
        if(nodeIndex.has(k)) return nodeIndex.get(k);
        const id = nodes.length;
        nodeIndex.set(k,id);
        nodes.push({x:+x,y:+y});
        return id;
    };

    const edgeSet = new Set();
    for(let i=0;i<segs.length;i++){
        const arr = pointsOnSeg[i];
        arr.sort((a,b)=>a.t-b.t);
        for(let k=0;k<arr.length-1;k++){
            const p1 = arr[k];
            const p2 = arr[k+1];
            if(approxEqual(p1.x,p2.x) && approxEqual(p1.y,p2.y)) continue;
            const id1 = addNode(p1.x,p1.y);
            const id2 = addNode(p2.x,p2.y);
            const key = id1 < id2 ? id1+"-"+id2 : id2+"-"+id1;
            edgeSet.add(key);
        }
    }

    if(nodes.length < 3) return;

    const adj = Array.from({length:nodes.length},()=>[]);
    for(const k of edgeSet){
        const [a,b] = k.split("-").map(Number);
        adj[a].push(b);
        adj[b].push(a);
    }

    const cycles = findAllSimpleCycles(nodes, adj);

    for(const poly of cycles){
        let area = 0;
        for(let i=0;i<poly.length;i++){
            const p = poly[i];
            const q = poly[(i+1)%poly.length];
            area += p.x*q.y - q.x*p.y;
        }
        area = Math.abs(area) * 0.5;
        if(area < 1e-3) continue;
        if(!polygonIsSimple(poly)) continue;

        let capturedCount = 0;

        for(let i=scrollingStars.length-1;i>=0;i--){
            const s = scrollingStars[i];
            if(pointInPolygon(s.x, s.y, poly)){
                caughtStars.push({
                    x: s.x,
                    y: s.y,
                    size: s.size,
                    progress: 0,
                    value: s.value || 1
                });
                capturedCount += s.value || 1;
                scrollingStars.splice(i,1);
            }
        }

        if (capturedCount >= 1 && capturedCount <= 3) {
            get01.currentTime = 0; get01.play();
        } else if (capturedCount >= 4 && capturedCount <= 8) {
            get02.currentTime = 0; get02.play();
        } else if (capturedCount >= 9) {
            get03.currentTime = 0; get03.play();
        }
    }
}

function gameLoopWrapper(time, sessionId) {
    if (sessionId !== gameSessionId) return; 
    gameLoop(time);
    if (gameRunning) {
        requestAnimationFrame(t => gameLoopWrapper(t, sessionId));
    }
}

const STEP_RATE = 0.3; //■加速度・0.2＝２０％アップという事。
const MAX_STEP = 5;

//-----------------------------------------------------------
// gameLoop 本体
//-----------------------------------------------------------
function gameLoop(time){
    const delta = time - lastTime;
    lastTime = time;

    if (speedLevel < MAX_STEP) {
        speedUpTimer -= delta;
        if (speedUpTimer <= 0) {
            speedLevel++;
            speedUpTimer = STEP_TIME; 
            scrollSpeed = BASE_SCROLL_SPEED * (1 + speedLevel * STEP_RATE);
        }
    }

    if (speedDownSETimer > 0) {
        speedDownSETimer -= delta;
        if (speedDownSETimer <= 0) {
            down01.currentTime = 0;
            down01.play();
            speedLevel = Math.max(0, speedLevel - 1);
            speedUpTimer = STEP_TIME;
            scrollSpeed = BASE_SCROLL_SPEED * (1 + speedLevel * STEP_RATE);
            speedDownSETimer = -1;
        }
    }

    if (!starSpawnUnlocked && points.length >= 8) {
        starSpawnUnlocked = true;
    }

    gauge -= delta * 0.01;
    if (gauge < 0) gauge = 0;

    for(let p of points) p.y += scrollSpeed;
    for(let l of fixedLines){
        l.start.y += scrollSpeed;
        l.end.y   += scrollSpeed;
    }
    for(let s of scrollingStars) s.y += scrollSpeed;

    for(let i=scrollingStars.length-1;i>=0;i--){
        if(scrollingStars[i].y - scrollingStars[i].size > canvas.height){
            scrollingStars.splice(i,1);
        }
    }

    if (starSpawnUnlocked) {
        const targetCount = 1 + Math.floor(Math.random() * 5);
        let guard = 0;
        while (scrollingStars.length < targetCount && guard < 10) {
            spawnScrollingStar();
            guard++;
        }
    }

    if(flowingStar){
        flowingStar.x += flowingStar.vx;
        flowingStar.y += flowingStar.vy;
        if(flowingStar.y > canvas.height+40 || flowingStar.x < -40 || flowingStar.x > canvas.width+40){
            flowingStar = null;
            flowingCooldown = 3000;
        }
    } else {
        flowingCooldown -= delta;
        if(flowingCooldown <= 0) spawnFlowingStar();
    }

if(currentPoint.y > canvas.height){
        gameRunning = false;
        
        // ボタンのテキストを RESTART に変更
        startButton.innerText = "RESTART";
        
        // ボタンを包んでいる「コンテナ」ごと再表示する
        const ui = document.getElementById("uiContainer");
        ui.style.display = "block";
        
        // ゲームオーバー時は「操作説明」を隠してスッキリさせる（お好みで）
        document.getElementById("instructions").style.display = "none";
        document.getElementById("gameTitle").innerText = "GAME OVER";
        
        return;
    }

    lastSpawn += delta;
    if(lastSpawn > spawnInterval){
        lastSpawn = 0;
        spawnPoint();
    }

    for(let i=caughtStars.length-1;i>=0;i--){
        const c = caughtStars[i];
        if(c.origX === undefined){
            c.origX = c.x; c.origY = c.y; c.progress = 0;
        }
        c.progress += delta * 0.0015;
        const t = Math.min(c.progress,1);
        const tx = canvas.width-40;
        const ty = canvas.height-50;
        const cx = canvas.width*0.65;
        const cy = canvas.height*0.35-80;
        c.x = (1-t)*(1-t)*c.origX + 2*(1-t)*t*cx + t*t*tx;
        c.y = (1-t)*(1-t)*c.origY + 2*(1-t)*t*cy + t*t*ty;

        if(Math.hypot(tx-c.x, ty-c.y) < 12){
            spawnArrivalParticles(tx,ty,12);
            starScore += c.value || 1;
            if (speedDownSETimer < 0 && starScore >= nextSpeedDownThreshold) {
                speedDownSETimer = 1000; 
                while (starScore >= nextSpeedDownThreshold) {
                    nextSpeedDownThreshold += 30;
                }
            }
            caughtStars.splice(i,1);
        }
    }

    updateArrivalParticles();

    if(activeLine){
        const dx = activeLine.target.x - activeLine.start.x;
        const dy = activeLine.target.y - activeLine.start.y;
        const dist = Math.hypot(dx,dy);
        activeLine.progress += lineSpeed;
        const t = Math.min(activeLine.progress / dist, 1);
        const x = activeLine.start.x + dx*t;
        const y = activeLine.start.y + dy*t;

        let cancel = false;
        if(flowingStar && distancePointToLine(flowingStar.x,flowingStar.y,activeLine.start.x,activeLine.start.y,x,y) < flowingStar.size + 4) cancel = true;
        for(let s of scrollingStars){
            if(distancePointToLine(s.x,s.y,activeLine.start.x,activeLine.start.y,x,y) < s.size * 0.45) cancel = true;
        }

        if(cancel){
            activeLine = null;
        } else if(t >= 1){
            const A = {x:activeLine.start.x,y:activeLine.start.y};
            const B = {x:activeLine.target.x,y:activeLine.target.y};
            activeLine.target.used = true;
            fixedLines.push({start:A,end:B});
            processPolygonsAfterAddingSegment();
            currentPoint = activeLine.target;

            if (!starSpawnUnlocked) {
                starSpawnUnlocked = true;
                starSpawnDelay = 800;
            }

            gauge = Math.min(gauge + 30 + dist*0.05, gaugeMax);
            const addedScore = Math.floor(dist);
            score += addedScore;
            if (limitGauge < LIMIT_GAUGE_MAX) {
                limitGauge = Math.min(limitGauge + addedScore, LIMIT_GAUGE_MAX);
            }
            activeLine = null;
        }
    }

    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle="#0ff";
    ctx.lineWidth=4;
    for(let l of fixedLines){
        ctx.beginPath();
        ctx.moveTo(l.start.x,l.start.y);
        ctx.lineTo(l.end.x,l.end.y);
        ctx.stroke();
    }

    if(activeLine){
        const dx=activeLine.target.x-activeLine.start.x;
        const dy=activeLine.target.y-activeLine.start.y;
        const dist=Math.hypot(dx,dy);
        const t=Math.min(activeLine.progress/dist,1);
        const x=activeLine.start.x+dx*t;
        const y=activeLine.start.y+dy*t;
        ctx.beginPath();
        ctx.moveTo(activeLine.start.x,activeLine.start.y);
        ctx.lineTo(x,y);
        ctx.stroke();
    }

// --- 修正後：輝くフラグを見て色を分ける ---
    for(let s of scrollingStars) {
        if (s.isShining) {
            // 必殺技演出中：白く光らせる
            ctx.save();
            ctx.shadowBlur = 15;
            ctx.shadowColor = "white";
            drawSpecialWhiteStar(s.x, s.y, s.size);
            ctx.restore();
        } else {
            // 通常時：いつもの黄色
            drawStar(s.x, s.y, s.size);
        }
    }

    for(let s of caughtStars)   drawStar(s.x,s.y,s.size);

    for(const p of arrivalParticles){
        ctx.fillStyle=`rgba(255,255,180,${Math.max(0,p.life/30)})`;
        ctx.beginPath();
        ctx.arc(p.x,p.y,2,0,Math.PI*2);
        ctx.fill();
    }

    if(flowingStar) drawStar(flowingStar.x,flowingStar.y,flowingStar.size);

    ctx.fillStyle="white";
    for(let p of points){
        ctx.beginPath();
        ctx.arc(p.x,p.y,pointRadius,0,Math.PI*2);
        ctx.fill();
    }

    ctx.fillStyle="yellow";
    ctx.beginPath();
    ctx.arc(currentPoint.x,currentPoint.y,pointRadius+2,0,Math.PI*2);
    ctx.fill();

//    ctx.fillStyle="#0f0";
//    ctx.fillRect(20,20,(gauge/gaugeMax)*200,20);
    ctx.strokeStyle="#fff";
//    ctx.strokeRect(20,20,200,20);

    ctx.fillStyle="#fff";
    ctx.font="24px sans-serif";
    ctx.fillText("Score: "+score,20,40); // 座標 70 から 40 に変更

    drawStar(canvas.width-40,canvas.height-50,16);
    ctx.font="20px sans-serif";
    ctx.fillText("x "+starScore,canvas.width-70,canvas.height-20);

    // --- 左下ゲージ描画 ---
    ctx.fillStyle = "#333";
    ctx.fillRect(20, canvas.height - 40, 150, 15);
    ctx.fillStyle = "deepskyblue";
    ctx.fillRect(20, canvas.height - 40, (limitGauge / LIMIT_GAUGE_MAX) * 150, 15);
    ctx.strokeStyle = "white";
    ctx.lineWidth = 1;
    ctx.strokeRect(20, canvas.height - 40, 150, 15);

    if (limitGauge >= LIMIT_GAUGE_MAX) {
        const pulse = Math.sin(Date.now() / 150) * 3;
        ctx.save();
        ctx.shadowBlur = 15;
        ctx.shadowColor = "white";
        drawSpecialWhiteStar(40, canvas.height - 70, 20 + pulse);
        ctx.restore();
        ctx.fillStyle = "white";
        ctx.font = "12px sans-serif";
        ctx.fillText("READY!", 25, canvas.height - 95);
    }
} // ★ gameLoop の閉じカッコ

//-----------------------------------------------------------
function drawStar(cx,cy,size){
    ctx.fillStyle="yellow";
    ctx.beginPath();
    ctx.moveTo(cx,cy-size);
    for(let i=1;i<5;i++){
        const a=i*4*Math.PI/5-Math.PI/2;
        ctx.lineTo(cx+Math.cos(a)*size,cy+Math.sin(a)*size);
    }
    ctx.closePath();
    ctx.fill();
}

function drawSpecialWhiteStar(cx, cy, size) {
    ctx.fillStyle = "white"; 
    ctx.beginPath();
    ctx.moveTo(cx, cy - size);
    for (let i = 1; i < 5; i++) {
        const a = i * 4 * Math.PI / 5 - Math.PI / 2;
        ctx.lineTo(cx + Math.cos(a) * size, cy + Math.sin(a) * size);
    }
    ctx.closePath();
    ctx.fill();
}

async function startSpecialStarBurst() {
    if (isSpecialEffect) return;
    isSpecialEffect = true;
    
    const prevSpeed = scrollSpeed;
    scrollSpeed = 0;
    change01.currentTime = 0;
    change01.play();

    // ★ ここを追加！ 画面内の星すべてに「輝けフラグ」を立てる
    for (let s of scrollingStars) {
        s.isShining = true; 
    }
    
    // 1秒間、輝いている状態をキープ（この間、gameLoopが白く描画し続けます）
    await new Promise(resolve => setTimeout(resolve, 1000));

    // 全ての星を回収（ここは既存のまま）
    for (let s of scrollingStars) {
        caughtStars.push({
            x: s.x, y: s.y, size: s.size, progress: 0, value: s.value || 1
        });
    }
    scrollingStars = []; 

    scrollSpeed = prevSpeed;
    limitGauge = 0;
    isSpecialEffect = false;
}
