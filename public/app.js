const roomsEl = document.querySelector("#rooms");
const summaryEl = document.querySelector("#summary");
const searchInput = document.querySelector("#searchInput");
const hiddenToggle = document.querySelector("#hiddenToggle");
const saveButton = document.querySelector("#saveButton");
const reloadButton = document.querySelector("#reloadButton");
const toastEl = document.querySelector("#toast");

let layout = null;
let userKey = "";
let dragged = null;
let placeholder = document.createElement("div");
let dirty = false;
let toastTimer = null;

placeholder.className = "placeholder";

function serviceId(service) {
  return service.uniqueId || service.nameBasedUniqueId || `${service.bridge}-${service.aid}-${service.iid}`;
}

function serviceLabel(service) {
  return service.customName || service.name || "Unnamed";
}

function setDirty(nextDirty) {
  dirty = nextDirty;
  saveButton.classList.toggle("dirty", dirty);
  saveButton.textContent = dirty ? "Save *" : "Save";
}

function showToast(message) {
  clearTimeout(toastTimer);
  toastEl.textContent = message;
  toastEl.classList.add("visible");
  toastTimer = setTimeout(() => toastEl.classList.remove("visible"), 2400);
}

function currentRooms() {
  return layout?.[userKey] || [];
}

function updateSummary() {
  const rooms = currentRooms();
  const services = rooms.reduce((total, room) => total + (room.services?.length || 0), 0);
  summaryEl.textContent = `${rooms.length} rooms, ${services} services`;
}

function matchesFilter(service) {
  if (!hiddenToggle.checked && service.hidden) return false;

  const query = searchInput.value.trim().toLowerCase();
  if (!query) return true;

  return [serviceLabel(service), service.customType, service.serial, service.bridge]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(query));
}

function createServiceCard(service, roomIndex, serviceIndex) {
  const card = document.createElement("article");
  card.className = "service";
  card.draggable = true;
  card.dataset.roomIndex = String(roomIndex);
  card.dataset.serviceIndex = String(serviceIndex);
  card.dataset.id = serviceId(service);

  const type = service.customType || "Service";
  const hiddenBadge = service.hidden ? `<span class="badge hidden">hidden</span>` : "";
  const nameBadge = service.customName ? `<span class="badge">${escapeHtml(service.name || "")}</span>` : "";

  card.innerHTML = `
    <div class="handle" aria-hidden="true">⋮</div>
    <div>
      <div class="service-title">${escapeHtml(serviceLabel(service))}</div>
      <div class="meta">
        <span class="badge">${escapeHtml(type)}</span>
        ${hiddenBadge}
        ${nameBadge}
      </div>
    </div>
  `;

  card.addEventListener("dragstart", (event) => {
    dragged = { roomIndex, serviceIndex, id: serviceId(service) };
    card.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", dragged.id);
  });

  card.addEventListener("dragend", () => {
    card.classList.remove("dragging");
    placeholder.remove();
    document.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
    dragged = null;
  });

  return card;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function createRoom(room, roomIndex) {
  const section = document.createElement("section");
  section.className = "room";

  const visibleServices = (room.services || []).filter(matchesFilter);

  section.innerHTML = `
    <div class="room-header">
      <h2>${escapeHtml(room.name)}</h2>
      <span class="count">${visibleServices.length}/${room.services?.length || 0}</span>
    </div>
  `;

  const list = document.createElement("div");
  list.className = "service-list";
  list.dataset.roomIndex = String(roomIndex);

  list.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!dragged) return;

    const after = getAfterElement(list, event.clientY);
    list.classList.add("drag-over");
    if (after) {
      list.insertBefore(placeholder, after);
    } else {
      list.appendChild(placeholder);
    }
  });

  list.addEventListener("dragleave", (event) => {
    if (!list.contains(event.relatedTarget)) {
      list.classList.remove("drag-over");
    }
  });

  list.addEventListener("drop", (event) => {
    event.preventDefault();
    list.classList.remove("drag-over");
    if (!dragged) return;

    moveDraggedService(Number(list.dataset.roomIndex), placeholder);
  });

  visibleServices.forEach((service) => {
    const realIndex = room.services.indexOf(service);
    list.appendChild(createServiceCard(service, roomIndex, realIndex));
  });

  if (visibleServices.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No services";
    list.appendChild(empty);
  }

  section.appendChild(list);
  return section;
}

function getAfterElement(container, y) {
  const cards = [...container.querySelectorAll(".service:not(.dragging)")];
  return cards.reduce(
    (closest, child) => {
      const box = child.getBoundingClientRect();
      const offset = y - box.top - box.height / 2;
      if (offset < 0 && offset > closest.offset) {
        return { offset, element: child };
      }
      return closest;
    },
    { offset: Number.NEGATIVE_INFINITY, element: null }
  ).element;
}

function moveDraggedService(targetRoomIndex, marker) {
  const rooms = currentRooms();
  const sourceRoom = rooms[dragged.roomIndex];
  const targetRoom = rooms[targetRoomIndex];
  const sourceServices = sourceRoom.services || [];
  const targetServices = targetRoom.services || [];
  const sourceIndex = sourceServices.findIndex((service) => serviceId(service) === dragged.id);

  if (sourceIndex === -1) return;

  const [service] = sourceServices.splice(sourceIndex, 1);
  let targetIndex = targetServices.length;
  const afterCard = marker.nextElementSibling;

  if (afterCard?.classList.contains("service")) {
    targetIndex = targetServices.findIndex((item) => serviceId(item) === afterCard.dataset.id);
  }

  if (targetRoomIndex === dragged.roomIndex && sourceIndex < targetIndex) {
    targetIndex -= 1;
  }

  targetServices.splice(Math.max(targetIndex, 0), 0, service);
  targetRoom.services = targetServices;
  setDirty(true);
  render();
}

function render() {
  updateSummary();
  roomsEl.replaceChildren(...currentRooms().map(createRoom));
}

async function loadLayout() {
  saveButton.disabled = true;
  reloadButton.disabled = true;

  const response = await fetch("/api/layout");
  if (!response.ok) throw new Error("Failed to load layout");

  layout = await response.json();
  userKey = Object.keys(layout)[0] || "";
  setDirty(false);
  render();
  saveButton.disabled = false;
  reloadButton.disabled = false;
}

async function saveLayout() {
  saveButton.disabled = true;
  const response = await fetch("/api/layout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(layout)
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "Failed to save layout");
  }

  setDirty(false);
  saveButton.disabled = false;
  showToast("uiAccessoriesLayout.json saved");
}

saveButton.addEventListener("click", () => {
  saveLayout().catch((error) => {
    saveButton.disabled = false;
    showToast(error.message);
  });
});

reloadButton.addEventListener("click", () => {
  loadLayout().then(() => showToast("Layout reloaded")).catch((error) => showToast(error.message));
});

searchInput.addEventListener("input", render);
hiddenToggle.addEventListener("change", render);

window.addEventListener("beforeunload", (event) => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = "";
});

loadLayout().catch((error) => {
  summaryEl.textContent = error.message;
  showToast(error.message);
});
