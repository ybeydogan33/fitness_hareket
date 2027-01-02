<?php
// Antrenman sitesinin kayıtları: profil, günlük kalori kayıtları, günlük sohbetler ve görseller.
// Bu dosya şifreli /antrenman klasöründe durur; veriler web'den erişilemeyen bir klasörde tutulur.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

// Veri klasörü ve giriş kontrolü auth.php'de (site kökünün dışı, web'den erişilemez)
require __DIR__ . '/auth.php';
foreach (['chats', 'img', 'threads', 'jobs'] as $d) if (!is_dir("$base/$d")) @mkdir("$base/$d", 0700, true);

function out($x, $code = 200) { http_response_code($code); echo json_encode($x, JSON_UNESCAPED_UNICODE); exit; }
function rj($f, $def) { if (!is_file($f)) return $def; $j = json_decode(file_get_contents($f), true); return $j === null ? $def : $j; }
function wj($f, $x) {
  $tmp = $f . '.' . bin2hex(random_bytes(4)) . '.tmp';
  if (file_put_contents($tmp, json_encode($x, JSON_UNESCAPED_UNICODE)) === false) out(['e' => 'Sunucuya yazılamadı'], 500);
  rename($tmp, $f);
}
function ms() { return round(microtime(true) * 1000); }
// Arka plan işleri (Gemini soruları): jobs/<id>.json → { s: run|done|err, at, m, j, log }
function jobOk($id) { return is_string($id) && preg_match('/^[a-z0-9-]{5,90}$/', $id); }
function jobRead($f) {
  $x = rj($f, null);
  if (!is_array($x)) return ['s' => 'none'];
  if (($x['s'] ?? '') === 'run' && ms() - ($x['at'] ?? 0) > 240000) return ['s' => 'dead']; // sunucu işi yarıda kesmiş
  return $x;
}
// Hazır cevabı ver; ilk kez okunuyorsa kullanım sayacı bir kere işlensin diye "seen" işaretlenir
function jobGive($f, $x) { if (($x['s'] ?? '') === 'done' && empty($x['seen'])) wj($f, ['seen' => 1] + $x); out($x); }
function dateOk($d) { return is_string($d) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $d); }

$a = $_GET['a'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];

// Giriş yapılmadıysa hiçbir kayda erişilemez
if (!auth_ok()) out(['e' => 'login'], 401); // hesap yoksa da kapalı (önce kurulum)

if ($method === 'GET' && $a === 'auth') {
  out(['ok' => 1, 'hasLogin' => auth_has_creds(), 'user' => auth_has_creds() ? auth_creds()['user'] : '', 'viaCookie' => auth_token_valid()]);
}

if ($method === 'GET' && $a === 'img') {
  $id = $_GET['id'] ?? '';
  if (!preg_match('/^[a-f0-9]{40}$/', $id)) out(['e' => 'id'], 400);
  $f = "$base/img/$id.jpg";
  if (!is_file($f)) out(['e' => 'yok'], 404);
  header('Content-Type: image/jpeg');
  header('Cache-Control: private, max-age=31536000, immutable');
  readfile($f);
  exit;
}

if ($method === 'GET' && $a === 'load') {
  $chats = [];
  foreach (glob("$base/chats/*.json") ?: [] as $f) $chats[basename($f, '.json')] = rj($f, []);
  $threads = [];
  foreach (glob("$base/threads/*.json") ?: [] as $f) { $t = rj($f, null); if (is_array($t)) $threads[basename($f, '.json')] = $t; }
  out([
    'ok' => 1,
    'profile' => rj("$base/profile.json", null),
    'cal' => (object) rj("$base/cal.json", []),
    'caldel' => (object) rj("$base/caldel.json", []), // silinen günler: { tarih: silinme zamanı (ms) }
    'chats' => (object) $chats,
    'threads' => (object) $threads,
    'threaddel' => (object) rj("$base/threaddel.json", []), // silinen sohbetler: { id: silinme zamanı (ms) }
    'settings' => (object) rj("$base/settings.json", []),
    'usage' => (object) rj("$base/usage.json", []),
  ]);
}

if ($method === 'GET' && $a === 'job') {
  $id = $_GET['id'] ?? '';
  if (!jobOk($id)) out(['e' => 'id'], 400);
  jobGive("$base/jobs/$id.json", jobRead("$base/jobs/$id.json"));
}

if ($method !== 'POST') out(['e' => 'method'], 405);
$in = json_decode(file_get_contents('php://input'), true);
if (!is_array($in)) out(['e' => 'json'], 400);

switch ($a) {
  case 'auth_set':
    // Şifre değiştirirken mevcut şifre sorulur (çalınmış bir çerezle şifre değiştirilemesin)
    if (auth_has_creds() && !password_verify((string) ($in['old'] ?? ''), (string) auth_creds()['hash'])) { usleep(700000); out(['e' => 'Mevcut şifre yanlış.'], 400); }
    $e = auth_set($in['user'] ?? '', $in['pass'] ?? '');
    if ($e !== '') out(['e' => $e], 400);
    auth_keep_only_current(); // diğer cihazlardaki oturumlar kapanır
    out(['ok' => 1]);

  case 'logout':
    auth_logout(!empty($in['all']));
    out(['ok' => 1]);

  case 'profile':
    if (!is_array($in['profile'] ?? null)) out(['e' => 'profile'], 400);
    wj("$base/profile.json", $in['profile']);
    out(['ok' => 1]);

  case 'calday':
    $d = $in['date'] ?? '';
    if (!dateOk($d)) out(['e' => 'date'], 400);
    $cal = rj("$base/cal.json", []);
    $del = rj("$base/caldel.json", []); // silinen günlerin izi: başka cihaz eski halini geri yükleyemesin
    if (($in['day'] ?? null) === null) {
      $u = is_numeric($in['u'] ?? null) ? (float) $in['u'] : round(microtime(true) * 1000);
      if (isset($cal[$d]['u']) && $u < $cal[$d]['u']) out(['ok' => 1, 'day' => $cal[$d]]); // silindikten sonra başka cihazda düzenlenmiş
      unset($cal[$d]);
      $del[$d] = max($del[$d] ?? 0, $u);
    }
    elseif (is_array($in['day'])) {
      if (isset($del[$d]) && ($in['day']['u'] ?? 0) <= $del[$d]) out(['ok' => 1, 'deleted' => $del[$d]]); // silinmiş günün eski hali
      if (isset($cal[$d]['u'], $in['day']['u']) && $in['day']['u'] < $cal[$d]['u']) out(['ok' => 1, 'day' => $cal[$d]]); // sunucudaki daha yeni
      $cal[$d] = $in['day'];
      unset($del[$d]);
    }
    else out(['e' => 'day'], 400);
    wj("$base/cal.json", (object) $cal);
    wj("$base/caldel.json", (object) $del);
    out(['ok' => 1]);

  case 'chat':
    $d = $in['date'] ?? '';
    if (!dateOk($d) || !is_array($in['messages'] ?? null)) out(['e' => 'chat'], 400);
    $f = "$base/chats/$d.json";
    if (!$in['messages']) { @unlink($f); out(['ok' => 1]); }
    wj($f, array_values($in['messages']));
    out(['ok' => 1]);

  case 'thread':
    // Sohbet (konuşma): { id, kind, created, msgs: [...] }
    $t = $in['thread'] ?? null;
    if (!is_array($t) || !preg_match('/^[a-z0-9-]{3,40}$/', $t['id'] ?? '') || !is_array($t['msgs'] ?? null)) out(['e' => 'thread'], 400);
    $f = "$base/threads/{$t['id']}.json";
    if (isset(rj("$base/threaddel.json", [])[$t['id']])) out(['ok' => 1, 'deleted' => 1]); // silinmiş sohbet başka cihazdan geri gelmesin
    $old = rj($f, null);
    if (is_array($old) && is_array($old['msgs'] ?? null)) {
      // İki cihazdan yazılmış olabilir: mesajları birleştir, hiçbiri kaybolmasın
      $seen = []; $all = [];
      foreach (array_merge($old['msgs'], $t['msgs']) as $m) {
        if (!is_array($m)) continue;
        $key = ($m['r'] ?? '') . '|' . ($m['ts'] ?? 0) . '|' . md5(json_encode($m['t'] ?? ($m['x'] ?? ($m['d'] ?? ''))));
        if (isset($seen[$key])) continue;
        $seen[$key] = 1; $all[] = $m;
      }
      usort($all, function ($a, $b) { return ($a['ts'] ?? 0) <=> ($b['ts'] ?? 0); });
      $t['msgs'] = $all;
      $t['created'] = min($old['created'] ?? PHP_INT_MAX, $t['created'] ?? PHP_INT_MAX);
    }
    wj($f, $t);
    out(['ok' => 1, 'thread' => $t]);

  case 'threaddel':
    // Sohbeti kalıcı sil: izi kalır (başka cihaz geri yükleyemesin), başka sohbette kullanılmayan fotoğrafları da silinir
    $id = $in['id'] ?? '';
    if (!is_string($id) || !preg_match('/^[a-z0-9-]{3,40}$/', $id)) out(['e' => 'id'], 400);
    $del = rj("$base/threaddel.json", []);
    $del[$id] = round(microtime(true) * 1000);
    wj("$base/threaddel.json", (object) $del);
    $imgsOf = function ($t) { $r = []; foreach ((is_array($t) ? ($t['msgs'] ?? []) : []) as $m) foreach (($m['imgs'] ?? []) as $x) if (is_string($x) && preg_match('/^[a-f0-9]{40}$/', $x)) $r[$x] = 1; return $r; };
    foreach (glob("$base/jobs/c-$id-*.json") ?: [] as $g) @unlink($g);
    $f = "$base/threads/$id.json";
    $imgs = $imgsOf(rj($f, null));
    if (is_file($f) && !@unlink($f)) out(['e' => 'Sohbet silinemedi'], 500);
    if ($imgs) {
      foreach (glob("$base/threads/*.json") ?: [] as $g) $imgs = array_diff_key($imgs, $imgsOf(rj($g, null)));
      foreach (array_keys($imgs) as $x) @unlink("$base/img/$x.jpg");
    }
    out(['ok' => 1]);

  case 'ask':
    // Gemini'ye sunucudan sor: sayfa kapansa da sürer, cevap jobs/ altında bekler. Aynı iş ikinci kez sorulmaz.
    $id = $in['job'] ?? ''; $models = $in['models'] ?? null; $body = $in['body'] ?? null;
    if (!jobOk($id) || !is_array($models) || !$models || count($models) > 15 || !is_array($body) || !is_array($body['contents'] ?? null)) out(['e' => 'ask'], 400);
    foreach ($models as $m) if (!is_string($m) || !preg_match('/^gemini-[a-z0-9.\-]{2,50}$/', $m)) out(['e' => 'model'], 400);
    $key = (string) (rj("$base/settings.json", [])['gemKey']['v'] ?? '');
    if ($key === '' || !function_exists('curl_init')) out(['s' => 'err', 'fallback' => 1]);
    $f = "$base/jobs/$id.json";
    $lk = fopen("$base/jobs/.lock", 'c'); flock($lk, LOCK_EX);
    $old = jobRead($f);
    $mine = !in_array($old['s'], ['run', 'done'], true);
    if ($mine) wj($f, ['s' => 'run', 'at' => ms()]);
    flock($lk, LOCK_UN); fclose($lk);
    if (!$mine) jobGive($f, $old);
    ignore_user_abort(true); @set_time_limit(300);
    foreach (glob("$base/jobs/*.json") ?: [] as $g) if (filemtime($g) < time() - 2 * 86400) @unlink($g);

    $api = getenv('GEMINI_BASE') ?: 'https://generativelanguage.googleapis.com'; // ortam değişkeni sadece denemeler için
    $json = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $end = microtime(true) + 170; $log = []; $res = null;
    foreach (array_values($models) as $m) {
      for ($try = 0; $try < 2 && microtime(true) < $end; $try++) {
        $c = curl_init("$api/v1beta/models/$m:generateContent");
        curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $json, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 100,
          CURLOPT_HTTPHEADER => ['Content-Type: application/json', "x-goog-api-key: $key"]]);
        $raw = curl_exec($c); $code = (int) curl_getinfo($c, CURLINFO_RESPONSE_CODE); curl_close($c);
        $j = is_string($raw) ? json_decode($raw, true) : null;
        if ($code === 200 && is_array($j)) { $res = ['s' => 'done', 'at' => ms(), 'm' => $m, 'j' => $j, 'log' => $log]; break 2; }
        if ($code === 429) {
          $daily = stripos((string) $raw, 'PerDay') !== false;
          $wait = preg_match('/"retryDelay"\s*:\s*"([\d.]+)s"/', (string) $raw, $w) ? (float) $w[1] : 0;
          if (!$daily && $try === 0 && $wait > 0 && $wait <= 20) { usleep((int) ($wait * 1e6) + 300000); continue; }
          $log[] = ['m' => $m, 's' => 429, 'j' => $j]; break;
        }
        if ($code >= 500) { if ($try === 0) { sleep(2); continue; } $log[] = ['m' => $m, 's' => $code]; break; }
        if ($code === 404) { $log[] = ['m' => $m, 's' => 404]; break; }
        // Google'a ulaşılamadı ya da sunucudan kabul etmedi (konum, anahtar kısıtı…): tarayıcı kendisi sorsun
        $res = ['s' => 'err', 'at' => ms(), 'fallback' => 1, 'why' => $code . ' ' . mb_substr((string) ($j['error']['message'] ?? ''), 0, 200)]; break 2;
      }
    }
    if (!$res) $res = ['s' => 'err', 'at' => ms(), 'log' => $log];
    wj($f, $res);
    out($res);

  case 'setting':
    // Cihazlar arası ayarlar: { k, v, u } — daha yeni olan kazanır
    $k = $in['k'] ?? '';
    if (!in_array($k, ['log', 'modes', 'active', 'model', 'models', 'gemKey', 'ghToken'], true) || !isset($in['u'])) out(['e' => 'setting'], 400);
    $s = rj("$base/settings.json", []);
    if (!isset($s[$k]) || $in['u'] >= ($s[$k]['u'] ?? 0)) {
      $s[$k] = ['v' => $in['v'] ?? null, 'u' => $in['u']];
      wj("$base/settings.json", (object) $s);
    }
    out(['ok' => 1, 'entry' => $s[$k]]);

  case 'usage':
    // Gemini kullanım sayacı: { day (Pasifik tarihi), model, inc: 0|1, limit?, full? }
    $day = $in['day'] ?? ''; $model = $in['model'] ?? '';
    if (!dateOk($day) || !preg_match('/^[a-z0-9.\-]{3,60}$/', $model)) out(['e' => 'usage'], 400);
    $u = rj("$base/usage.json", []);
    $e = $u[$day][$model] ?? ['n' => 0];
    if (!empty($in['inc'])) { $e['n'] = ($e['n'] ?? 0) + 1; unset($e['full']); } // başarılı cevap: dolu değil
    if (!empty($in['limit'])) $e['limit'] = (int) $in['limit'];
    if (!empty($in['full'])) $e['full'] = round(microtime(true) * 1000);
    $u[$day][$model] = $e;
    krsort($u);
    $u = array_slice($u, 0, 7, true);
    wj("$base/usage.json", (object) $u);
    out(['ok' => 1, 'day' => $u[$day]]);

  case 'img':
    $bin = base64_decode($in['data'] ?? '', true);
    if ($bin === false || strlen($bin) < 100 || strlen($bin) > 6 * 1024 * 1024) out(['e' => 'Görsel okunamadı'], 400);
    if (substr($bin, 0, 3) !== "\xFF\xD8\xFF") out(['e' => 'Sadece JPEG'], 400);
    $id = sha1($bin);
    $f = "$base/img/$id.jpg";
    if (!is_file($f) && file_put_contents($f, $bin) === false) out(['e' => 'Sunucuya yazılamadı'], 500);
    out(['ok' => 1, 'id' => $id]);
}
out(['e' => 'bilinmeyen işlem'], 400);
