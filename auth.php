<?php
// Site girişi: kullanıcı adı + şifre (hash'li), "beni hatırla" çerezi.
// Veriler web'den erişilemeyen veri klasöründe durur (api.php ile aynı yer).

$base = dirname(__DIR__, 2) . '/antrenman-data';
if (!is_dir($base) && !@mkdir($base, 0700, true)) {
  $base = __DIR__ . '/_data';
  if (!is_dir($base)) @mkdir($base, 0700, true);
  if (!is_file("$base/.htaccess")) @file_put_contents("$base/.htaccess", "Require all denied\n");
}

const AUTH_COOKIE = 'atk';
const REMEMBER_DAYS = 365;
const SESSION_HOURS = 12;

function auth_rj($f, $def) { if (!is_file($f)) return $def; $j = json_decode(file_get_contents($f), true); return $j === null ? $def : $j; }
function auth_wj($f, $x) { $tmp = $f . '.' . bin2hex(random_bytes(4)) . '.tmp'; file_put_contents($tmp, json_encode($x, JSON_UNESCAPED_UNICODE)); rename($tmp, $f); }

function auth_creds() { global $base; return auth_rj("$base/auth.json", null); }
function auth_has_creds() { $c = auth_creds(); return is_array($c) && !empty($c['user']) && !empty($c['hash']); }

// SiteGround "Protected URLs" (tarayıcı şifre penceresi) hâlâ açık mı?
// Sadece sunucunun kendi doğruladığı kullanıcı (PHP_AUTH_USER istemciden gelir, kullanılmaz)
function auth_basic_user() {
  foreach (['REMOTE_USER', 'REDIRECT_REMOTE_USER'] as $k) if (!empty($_SERVER[$k])) return $_SERVER[$k];
  return '';
}

function auth_cookie_path() {
  $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
  return $dir === '' ? '/' : $dir . '/';
}

function auth_token_valid() {
  global $base;
  $t = $_COOKIE[AUTH_COOKIE] ?? '';
  if (!preg_match('/^[a-f0-9]{64}$/', $t)) return false;
  $tokens = auth_rj("$base/tokens.json", []);
  $h = hash('sha256', $t);
  return isset($tokens[$h]) && ($tokens[$h]['exp'] ?? 0) > time();
}

// İçeri girebilir mi: sadece geçerli giriş çerezi.
// (Tarayıcının gönderdiği "Authorization" başlığına güvenilmez: istemci uydurabilir.)
function auth_ok() { return auth_token_valid(); }

function auth_login($user, $pass, $remember) {
  global $base;
  $ip = $_SERVER['REMOTE_ADDR'] ?? '?';
  $fails = auth_rj("$base/fails.json", []);
  $now = time();
  $mine = array_values(array_filter($fails[$ip] ?? [], function ($t) use ($now) { return $t > $now - 900; }));
  if (count($mine) >= 8) return 'Çok fazla hatalı deneme. 15 dakika sonra tekrar dene.';
  $c = auth_creds();
  $ok = is_array($c) && hash_equals((string) $c['user'], (string) $user) && password_verify((string) $pass, (string) $c['hash']);
  if (!$ok) {
    $mine[] = $now; $fails[$ip] = $mine; auth_wj("$base/fails.json", $fails);
    usleep(700000);
    return 'Kullanıcı adı ya da şifre yanlış.';
  }
  unset($fails[$ip]); auth_wj("$base/fails.json", (object) $fails);
  $token = bin2hex(random_bytes(32));
  $exp = $remember ? $now + REMEMBER_DAYS * 86400 : $now + SESSION_HOURS * 3600;
  $tokens = array_filter(auth_rj("$base/tokens.json", []), function ($x) use ($now) { return ($x['exp'] ?? 0) > $now; });
  $tokens[hash('sha256', $token)] = ['exp' => $exp, 'made' => $now, 'ua' => substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 120)];
  auth_wj("$base/tokens.json", (object) $tokens);
  setcookie(AUTH_COOKIE, $token, [
    'expires' => $remember ? $exp : 0,
    'path' => auth_cookie_path(),
    'secure' => true,
    'httponly' => true,
    'samesite' => 'Lax',
  ]);
  return '';
}

function auth_logout($all = false) {
  global $base;
  $tokens = auth_rj("$base/tokens.json", []);
  if ($all) $tokens = [];
  else unset($tokens[hash('sha256', $_COOKIE[AUTH_COOKIE] ?? '')]);
  auth_wj("$base/tokens.json", (object) $tokens);
  setcookie(AUTH_COOKIE, '', ['expires' => time() - 3600, 'path' => auth_cookie_path(), 'secure' => true, 'httponly' => true, 'samesite' => 'Lax']);
}

// Bu cihazın oturumu kalsın, diğer bütün oturumlar kapansın (şifre değişince)
function auth_keep_only_current() {
  global $base;
  $h = hash('sha256', $_COOKIE[AUTH_COOKIE] ?? '');
  $tokens = auth_rj("$base/tokens.json", []);
  auth_wj("$base/tokens.json", (object) (isset($tokens[$h]) ? [$h => $tokens[$h]] : []));
}

// Kullanıcı adı/şifre belirle ya da değiştir (sadece içerideyken)
function auth_set($user, $pass) {
  global $base;
  $user = trim((string) $user);
  if (!preg_match('/^[\p{L}\p{N}._-]{3,40}$/u', $user)) return 'Kullanıcı adı 3-40 karakter olmalı (harf, rakam, . _ -).';
  if (mb_strlen((string) $pass) < 8) return 'Şifre en az 8 karakter olmalı.';
  auth_wj("$base/auth.json", ['user' => $user, 'hash' => password_hash((string) $pass, PASSWORD_DEFAULT), 'set' => time()]);
  return '';
}

// ---------- Kurulum kodu ----------
// Giriş hesabı yokken hesap açmak için gerekir. Sunucu rastgele üretir ve web'den erişilemeyen
// veri klasörüne yazar (antrenman-data/setup-code.txt): sadece SiteGround'a girebilen okuyabilir.
function auth_setup_file() { global $base; return "$base/setup-code.txt"; }
function auth_setup_code() {
  $f = auth_setup_file();
  if (!is_file($f)) {
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $code = '';
    for ($i = 0; $i < 10; $i++) $code .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    file_put_contents($f, $code . "\n");
    @chmod($f, 0600);
  }
  return trim((string) file_get_contents($f));
}
// Hesabı kurulum koduyla aç (hesap yokken). Başarılıysa kod dosyası silinir.
function auth_setup($code, $user, $pass) {
  global $base;
  if (auth_has_creds()) return 'Hesap zaten kurulu.';
  $ip = $_SERVER['REMOTE_ADDR'] ?? '?';
  $fails = auth_rj("$base/fails.json", []);
  $now = time();
  $mine = array_values(array_filter($fails[$ip] ?? [], function ($t) use ($now) { return $t > $now - 900; }));
  if (count($mine) >= 8) return 'Çok fazla hatalı deneme. 15 dakika sonra tekrar dene.';
  $want = auth_setup_code();
  $got = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string) $code));
  if (!hash_equals($want, $got)) {
    $mine[] = $now; $fails[$ip] = $mine; auth_wj("$base/fails.json", $fails);
    usleep(700000);
    return 'Kurulum kodu yanlış.';
  }
  $e = auth_set($user, $pass);
  if ($e !== '') return $e;
  @unlink(auth_setup_file());
  return '';
}
