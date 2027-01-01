<?php
// Giriş kapısı: giriş yapılmışsa uygulamayı (app.html) gösterir, yapılmamışsa giriş ekranını.
require __DIR__ . '/auth.php';
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');

$err = '';
$isPost = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';
if ($isPost && isset($_POST['setup'])) {
  // Hesap kurulumu (hesap yokken, kurulum koduyla)
  if (($_POST['pass'] ?? '') !== ($_POST['pass2'] ?? '')) $err = 'Şifreler aynı değil.';
  else {
    $err = auth_setup($_POST['code'] ?? '', $_POST['user'] ?? '', $_POST['pass'] ?? '');
    if ($err === '') $err = auth_login($_POST['user'], $_POST['pass'], !empty($_POST['remember']));
    if ($err === '') { header('Location: ' . auth_cookie_path(), true, 303); exit; }
  }
} elseif ($isPost && isset($_POST['user'])) {
  if (!auth_has_creds()) $err = 'Önce hesap kurulmalı.';
  else {
    $err = auth_login($_POST['user'], $_POST['pass'] ?? '', !empty($_POST['remember']));
    if ($err === '') { header('Location: ' . auth_cookie_path(), true, 303); exit; }
  }
}

if (auth_has_creds() && auth_ok()) {
  header('Content-Type: text/html; charset=utf-8');
  readfile(__DIR__ . '/app.html');
  exit;
}

$setup = auth_has_creds();
if (!$setup) auth_setup_code(); // kod dosyası yoksa oluştur
$h = function ($s) { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); };
?><!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#f6f6f4" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0f1012" media="(prefers-color-scheme: dark)">
  <meta name="color-scheme" content="light dark">
  <meta name="robots" content="noindex">
  <title>Giriş · Antrenman Takip</title>
  <style>
    :root { color-scheme: light dark; --bg:#f6f6f4; --surface:#fff; --surface-2:#fff; --line:rgba(24,25,28,.09); --line-2:rgba(24,25,28,.14); --text:#18191c; --muted:#6c6e74; --accent:#18191c; --accent-ink:#fff; --danger:#c8372d; }
    @media (prefers-color-scheme: dark) { :root { --bg:#0f1012; --surface:#18191c; --surface-2:#212327; --line:rgba(255,255,255,.08); --line-2:rgba(255,255,255,.15); --text:#f2f2f0; --muted:#93959b; --accent:#f2f2f0; --accent-ink:#131416; --danger:#ef7268; } }
    * { box-sizing: border-box; }
    html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); }
    body { font: 16px/1.5 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif; -webkit-font-smoothing: antialiased;
      display: grid; place-items: center; padding: 24px 18px calc(24px + env(safe-area-inset-bottom)); }
    .box { width: 100%; max-width: 380px; }
    .logo { width: 60px; height: 60px; border-radius: 14px; background: var(--accent); color: var(--accent-ink); display: grid; place-items: center; margin-bottom: 20px; }
    .logo svg { width: 30px; height: 30px; }
    h1 { margin: 0; font-size: 30px; font-weight: 700; letter-spacing: -.02em; }
    .sub { margin: 6px 0 28px; color: var(--muted); font-size: 15px; }
    form { display: grid; gap: 18px; }
    label { display: grid; gap: 8px; font-size: 13px; font-weight: 600; color: var(--muted); }
    input[type=text], input[type=password] { width: 100%; height: 52px; padding: 0 16px; font: inherit; font-size: 16px; color: var(--text);
      background: var(--surface); border: 1px solid var(--line-2); border-radius: 14px; outline: none; transition: border-color .15s, background .15s; }
    input[type=text]:focus, input[type=password]:focus { border-color: var(--accent); background: var(--surface-2); }
    .pw { position: relative; }
    .pw input { padding-right: 64px; }
    .pw button { position: absolute; right: 8px; top: 8px; height: 36px; padding: 0 10px; border: 0; border-radius: 10px; background: none; color: var(--accent); font: inherit; font-size: 14px; font-weight: 500; cursor: pointer; }
    .remember { display: flex; align-items: center; gap: 12px; padding: 14px 16px; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; cursor: pointer; color: var(--text); font-size: 15px; font-weight: 500; }
    .remember input { width: 22px; height: 22px; margin: 0; accent-color: var(--accent); flex: none; }
    .remember small { display: block; color: var(--muted); font-size: 12.5px; font-weight: 400; }
    button.go { height: 54px; margin-top: 4px; border: 0; border-radius: 14px; background: var(--accent); color: var(--accent-ink); font: inherit; font-size: 17px; font-weight: 600; cursor: pointer; }
    button.go:active { opacity: .7; }
    .err { padding: 12px 14px; border-radius: 12px; background: color-mix(in srgb, var(--danger) 12%, transparent); color: var(--danger); font-size: 14px; }
    .note { color: var(--muted); font-size: 14px; }
  </style>
</head>
<body>
  <main class="box">
    <div class="logo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 6.5h11M6.5 17.5h11M4 9v6M20 9v6M2 11v2M22 11v2"/></svg></div>
    <h1>Antrenman Takip</h1>
    <?php if (!$setup): ?>
      <p class="sub">Hesap kur</p>
      <form method="post" autocomplete="on">
        <?php if ($err): ?><div class="err"><?= $h($err) ?></div><?php endif; ?>
        <p class="note">Kurulum kodu sunucuda: SiteGround → Site Tools → <b>File Manager</b> → <b>antrenman-data</b> klasörü → <b>setup-code.txt</b>.</p>
        <input type="hidden" name="setup" value="1">
        <label>Kurulum kodu
          <input type="text" name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required>
        </label>
        <label>Kullanıcı adı
          <input type="text" name="user" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required value="<?= $h($_POST['user'] ?? '') ?>">
        </label>
        <label>Şifre <small style="font-weight:400">(en az 8 karakter)</small>
          <span class="pw"><input type="password" name="pass" id="pass" autocomplete="new-password" required>
          <button type="button" id="showPass">Göster</button></span>
        </label>
        <label>Şifre (tekrar)
          <input type="password" name="pass2" autocomplete="new-password" required>
        </label>
        <label class="remember"><input type="checkbox" name="remember" value="1" checked>
          <span>Beni hatırla<small>Bu cihazda 1 yıl boyunca tekrar sormaz</small></span></label>
        <button class="go" type="submit">Hesabı kur ve gir</button>
      </form>
    <?php else: ?>
      <p class="sub">Devam etmek için giriş yap.</p>
      <form method="post" autocomplete="on">
        <?php if ($err): ?><div class="err"><?= $h($err) ?></div><?php endif; ?>
        <label>Kullanıcı adı
          <input type="text" name="user" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required value="<?= $h($_POST['user'] ?? '') ?>">
        </label>
        <label>Şifre
          <span class="pw"><input type="password" name="pass" id="pass" autocomplete="current-password" required>
          <button type="button" id="showPass">Göster</button></span>
        </label>
        <label class="remember"><input type="checkbox" name="remember" value="1" checked>
          <span>Beni hatırla<small>Bu cihazda 1 yıl boyunca tekrar sormaz</small></span></label>
        <button class="go" type="submit">Giriş yap</button>
      </form>
    <?php endif; ?>
  </main>
  <script src="login.js"></script>
</body>
</html>
