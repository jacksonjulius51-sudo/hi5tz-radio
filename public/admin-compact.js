(() => {
  const studio = document.getElementById("studio");
  if (!studio) return;

  function compactAdminSections() {
    if (studio.dataset.compactReady === "yes") return;
    const sections = [...studio.children].filter(el => el.matches("section.panel"));
    if (!sections.length) return;

    const toolbar = document.createElement("div");
    toolbar.className = "admin-compact-toolbar";
    toolbar.innerHTML = '<span>STATION CONTROL SECTIONS</span><div><button type="button" class="outline" data-expand-all>Expand all</button> <button type="button" class="outline" data-collapse-all>Collapse all</button></div>';
    studio.prepend(toolbar);

    sections.forEach((section, index) => {
      const heading = section.querySelector(":scope > h2") || section.querySelector(".panel-title h2") || section.querySelector(".vstudio-head h2");
      const eyebrow = section.querySelector(":scope > .eyebrow");
      if (!heading) return;

      const logout = section.querySelector("#logout");
      if (logout) {
        const logoutWrap = document.createElement("span");
        logoutWrap.className = "admin-logout-slot";
        toolbar.append(logoutWrap);
        logoutWrap.append(logout);
      }

      const details = document.createElement("details");
      details.className = "admin-section-accordion";
      details.dataset.section = String(index);
      const summary = document.createElement("summary");
      summary.innerHTML = '<span class="admin-section-label"></span><span class="admin-section-title"></span><span class="admin-section-hint">Tap to expand</span>';
      summary.querySelector(".admin-section-label").textContent = eyebrow?.textContent?.trim() || "STATION";
      summary.querySelector(".admin-section-title").textContent = heading.textContent.trim();
      const content = document.createElement("div");
      content.className = "admin-section-content";

      const children = [...section.children];
      children.forEach(child => {
        if (child === eyebrow || child === heading) return;
        if (child.classList.contains("panel-title") && child.contains(heading)) {
          [...child.children].forEach(n => { if (n !== heading && n !== logout) content.append(n); });
          child.remove();
          return;
        }
        content.append(child);
      });

      details.append(summary, content);
      section.replaceChildren(details);
      section.classList.add("admin-compact-panel");
    });

    toolbar.querySelector("[data-expand-all]").addEventListener("click", () => {
      studio.querySelectorAll(".admin-section-accordion").forEach(item => item.open = true);
    });
    toolbar.querySelector("[data-collapse-all]").addEventListener("click", () => {
      studio.querySelectorAll(".admin-section-accordion").forEach(item => item.open = false);
    });
    studio.addEventListener("toggle", event => {
      if (event.target.matches(".admin-section-accordion")) {
        const hint = event.target.querySelector(".admin-section-hint");
        if (hint) hint.textContent = event.target.open ? "Tap to minimize" : "Tap to expand";
      }
    }, true);
    studio.dataset.compactReady = "yes";
  }

  const observer = new MutationObserver(() => {
    if (!studio.hidden) compactAdminSections();
  });
  observer.observe(studio, { attributes: true, attributeFilter: ["hidden"] });
  if (!studio.hidden) compactAdminSections();
})();