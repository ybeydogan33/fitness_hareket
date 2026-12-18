// Giriş ekranı: şifreyi göster/gizle
const btn = document.getElementById("showPass");
const pass = document.getElementById("pass");
if (btn && pass) btn.addEventListener("click", () => {
  pass.type = pass.type === "password" ? "text" : "password";
  btn.textContent = pass.type === "password" ? "Göster" : "Gizle";
});
