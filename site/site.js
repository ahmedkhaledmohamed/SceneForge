// A copy of the public site can also be served without the API.
if (!location.pathname.startsWith("/landing/")) {
  for (const link of document.querySelectorAll("[data-studio]")) {
    link.href = "https://amesroom-studio.vercel.app" + link.getAttribute("href");
  }
}

const overview = document.querySelector("#overview-video");
if (overview) {
  const control = document.querySelector("#play-overview");
  control.hidden = false;
  function updateOverview() {
    control.classList.toggle("playing", !overview.paused);
    control.textContent = overview.paused
      ? (overview.ended ? "Replay overview" : overview.currentTime ? "Resume overview" : "Play overview · 0:18")
      : "Pause overview";
  }
  for (const event of ["play", "pause", "ended"]) overview.addEventListener(event, updateOverview);
  control.addEventListener("click", () => {
    if (!overview.paused) return overview.pause();
    overview.scrollIntoView({ block: "nearest" });
    overview.play().catch(() => overview.focus());
  });
}

const film = document.querySelector("#film");
if (film) {
  const stage = document.querySelector(".stage");
  const intro = document.querySelector(".intro");
  const player = document.querySelector(".player");
  const watch = document.querySelector("#watch");
  const play = document.querySelector("#play");
  const seek = player.querySelector("input");
  const cuts = document.querySelectorAll(".cuts button");
  const clock = player.querySelector(".clock");
  const error = document.querySelector("#play-error");

  function sync() {
    const t = film.currentTime;
    const current = Math.min(cuts.length - 1, Math.floor(t / 3));
    cuts.forEach((cut, i) => cut.setAttribute("aria-pressed", i === current ? "true" : "false"));
    seek.value = t;
    clock.textContent = "0:0" + Math.floor(t) + " / 0:09";
    play.setAttribute("aria-label", film.ended ? "Replay preview" : film.paused ? "Play preview" : "Pause preview");
    play.querySelector("path").setAttribute("d", film.paused ? "M4 2L18 10 4 18Z" : "M4 3H8V17H4ZM12 3H16V17H12Z");
  }

  function start() {
    error.hidden = true;
    film.play().catch(e => {
      if (e.name !== "AbortError") error.hidden = false;
    });
  }

  function openFilm(time) {
    player.hidden = false;
    intro.hidden = true;
    stage.classList.add("playing");
    stage.scrollIntoView({ block: "nearest" });
    film.currentTime = time;
    start();
    sync();
  }

  function closeFilm() {
    film.pause();
    film.load();
    player.hidden = true;
    intro.hidden = false;
    stage.classList.remove("playing");
    watch.focus();
    sync();
  }

  watch.onclick = () => {
    openFilm(0);
    play.focus({ preventScroll: true });
  };
  player.querySelector(".close").onclick = closeFilm;
  play.onclick = () => film.paused ? start() : film.pause();
  film.onclick = () => player.hidden ? watch.click() : play.click();
  seek.oninput = () => {
    film.pause();
    film.currentTime = Number(seek.value);
    sync();
  };
  cuts.forEach((cut, i) => {
    cut.onclick = () => openFilm(i * 3);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !player.hidden) closeFilm();
  });
  for (const event of ["timeupdate", "seeked", "play", "pause", "ended"]) {
    film.addEventListener(event, sync);
  }
}
