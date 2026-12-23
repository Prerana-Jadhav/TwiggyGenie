const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let cartRevision = null,
  cartOwner = null;
let token = sessionStorage.getItem("twiggy_token"),
  user = null,
  busy = false,
  voice = false,
  tracker = null;
const rupees = (n) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);
async function api(path, body, method) {
  const r = await fetch(path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json();
  if (!r.ok) {
    if (r.status === 401 && token) {
      token = null;
      sessionStorage.removeItem("twiggy_token");
      if (!$("#onboarding").open) $("#onboarding").showModal();
    }
    throw new Error(data.message || data.error || "Request failed");
  }
  return data;
}
let toastTimer;
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 5000);
}
function profileFromForm() {
  const f = new FormData($("#profile-form"));
  const p = {
    city: f.get("city"),
    diet: f.get("diet"),
    allergens: f.getAll("allergens"),
    budget: Number(f.get("budget")),
  };
  if (f.get("lat") !== "" && f.get("lng") !== "")
    p.address = {
      label: f.get("address_label") || "Home",
      lat: Number(f.get("lat")),
      lng: Number(f.get("lng")),
    };
  return p;
}
async function start(mode) {
  $("#profile-error").textContent = "";
  try {
    if (!$("#profile-form").reportValidity()) return;
    const f = new FormData($("#profile-form"));
    let result;
    if (mode === "login" || mode === "signup") {
      result = await api(`/api/auth/${mode}`, {
        email: f.get("email"),
        password: f.get("password"),
        profile: profileFromForm(),
      });
    } else if (token) {
      result = await api("/api/profile", profileFromForm(), "PUT");
      result = { user: { ...user, profile: result.profile } };
    } else result = await api("/api/eval/token", profileFromForm());
    if (result.token) {
      token = result.token;
      sessionStorage.setItem("twiggy_token", token);
    }
    user = result.user;
    $("#onboarding").close();
    await load();
  } catch (e) {
    $("#profile-error").textContent = e.message;
  }
}
$("#profile-form").addEventListener("submit", (e) => {
  e.preventDefault();
  start("demo");
});
$("#signup").onclick = () => start("signup");
$("#login").onclick = () => start("login");
function showProfile() {
  if (user) {
    const p = user.profile,
      f = $("#profile-form");
    for (const k of ["city", "diet", "budget"]) f.elements[k].value = p[k];
    $$("[name=allergens]").forEach(
      (x) => (x.checked = p.allergens.includes(x.value)),
    );
    f.elements.lat.value = p.address?.lat ?? "";
    f.elements.lng.value = p.address?.lng ?? "";
    f.elements.address_label.value = p.address?.label ?? "";
    $("#start").textContent = "Save my preferences ↗";
  }
  $("#onboarding").showModal();
}
$("#profile-nav").onclick = showProfile;
$("#location").onclick = showProfile;
$("#logout").onclick = async () => {
  await api("/api/auth/logout", {}).catch(() => {});
  sessionStorage.removeItem("twiggy_token");
  location.reload();
};
async function load() {
  user = await api("/api/profile");
  $("#location span").textContent = user.profile.city;
  $("#profile-badges").innerHTML = [
    user.profile.diet,
    ...user.profile.allergens.map((a) => "No " + a.replace("_", " ")),
    rupees(user.profile.budget) + " budget",
  ]
    .map((t) => `<span class="badge">${escape(t)}</span>`)
    .join("");
  await Promise.all([loadRestaurants(), refreshCart(), loadRecommendations()]);
}
const emoji = (c) =>
  /South/.test(c)
    ? "🥘"
    : /Chinese/.test(c)
      ? "🍜"
      : /Italian/.test(c)
        ? "🍕"
        : /North/.test(c)
          ? "🍛"
          : /Dessert/.test(c)
            ? "🍮"
            : "🥗";
async function loadRecommendations() {
  const result = await api("/api/tools/get_recommendations", { limit: 2 });
  const section = $("#recommendations");
  section.innerHTML = `<div class="recommendation-heading">✧ PICKED FOR ${escape(result.meal.toUpperCase())} <small>Live safe matches · India time</small></div><div class="recommendation-list">${result.suggestions.map((d) => `<button class="recommendation-pick" data-recommend="${escape(d.id)}"><span>${escape(d.name)}<small>${escape(d.restaurant_name)}</small></span><strong>${rupees(d.price)} +</strong></button>`).join("")}</div>`;
  section.hidden = !result.suggestions.length;
  $$("[data-recommend]").forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        try {
          await api("/api/tools/add_to_cart", {
            dish_id: b.dataset.recommend,
            quantity: 1,
          });
          await refreshCart();
          toast("Added to your table. Review with Genie before ordering.");
        } catch (e) {
          toast(e.message);
        } finally {
          b.disabled = false;
        }
      }),
  );
}
async function loadRestaurants(cuisine = "", limit = 6) {
  try {
    const d = await api("/api/tools/search_restaurants", {
      cuisine: cuisine || undefined,
      limit,
    });
    $("#restaurant-count").textContent =
      `${d.restaurants.length} SAFE KITCHENS FOR YOU`;
    $("#restaurants").innerHTML = d.restaurants.length
      ? d.restaurants
          .map(
            (r) =>
              `<button class="restaurant-card" data-restaurant="${escape(r.id)}"><div class="card-art"><span class="food-emoji" aria-hidden="true">${emoji(r.cuisine)}</span><span class="card-eta">◷ from ${r.eta_minutes} min</span></div><div class="card-body"><div class="card-name-row"><h3>${escape(r.name)}</h3><span class="rating">★ ${r.rating}</span></div><p>${escape(r.cuisine)} · ${r.distance_km} km</p><div class="card-footer"><span>${r.safe_dishes} safe choices</span><span>from ${rupees(r.min_price)} ↗</span></div></div></button>`,
          )
          .join("")
      : '<p class="empty-state">No kitchens match these preferences. Try another cuisine or update your budget.</p>';
    $$("[data-restaurant]").forEach(
      (b) => (b.onclick = () => openMenu(b.dataset.restaurant)),
    );
  } catch (e) {
    toast(e.message);
  }
}
$("#more-kitchens").onclick = () =>
  loadRestaurants($(".chip.active")?.dataset.cuisine || "", 30);
$("#filters").onclick = (e) => {
  const b = e.target.closest("[data-cuisine]");
  if (!b) return;
  $$(".chip").forEach((x) => x.classList.toggle("active", x === b));
  loadRestaurants(b.dataset.cuisine);
};
async function openMenu(id) {
  try {
    const d = await api("/api/tools/get_menu", { restaurant_id: id });
    $("#menu-content").innerHTML =
      `<div class="eyebrow">${escape(d.restaurant.cuisine)} · ${escape(d.restaurant.city)}</div><h2>${escape(d.restaurant.name)}</h2><p>Every choice is checked against your profile. Ingredients are based on the supplied catalogue.</p>` +
      d.dishes
        .sort((a, b) => Number(b.eligible) - Number(a.eligible))
        .map(
          (x) =>
            `<div class="menu-row"><div><h3>${escape(x.name)} <span class="badge">${escape(x.veg_type)}</span></h3><p>${rupees(x.price)} · ${x.eta_minutes} min · Spice ${x.spice_level}/5</p><p>${x.allergens.length ? "Contains: " + escape(x.allergens.join(", ")) : "No listed allergens"}${x.jain_friendly ? " · Jain friendly" : ""}</p>${!x.eligible ? `<p>Blocked: ${escape(x.blocked_by.join(", "))}</p>` : ""}</div><button class="add-button" data-add="${escape(x.id)}" ${x.eligible ? "" : "disabled"}>${x.eligible ? "+ Add" : "Protected"}</button></div>`,
        )
        .join("");
    $$("[data-add]").forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          try {
            await api("/api/tools/add_to_cart", {
              dish_id: b.dataset.add,
              quantity: 1,
            });
            await refreshCart();
            toast("Added to your table");
          } catch (e) {
            toast(e.message);
          } finally {
            b.disabled = false;
          }
        }),
    );
    $("#menu-dialog").showModal();
  } catch (e) {
    toast(e.message);
  }
}
$("#close-menu").onclick = () => $("#menu-dialog").close();
async function refreshCart() {
  const c = await api("/api/cart");
  if (cartOwner !== user?.id) {
    cartOwner = user?.id;
    cartRevision = null;
  }
  if (cartRevision !== null && c.revision < cartRevision) return c;
  if (cartRevision !== null && cartRevision !== c.revision)
    $$(".confirm-button").forEach((button) => button.remove());
  cartRevision = c.revision;
  $("#cart-count").textContent = c.items.reduce((s, i) => s + i.quantity, 0);
  $("#cart-summary").hidden = !c.items.length;
  $("#review").disabled = !c.ready_to_preview;
  $("#review").title = c.policy_issues?.map((i) => i.message).join(" ") || "";
  if (c.items.length) {
    $("#cart-items").innerHTML = c.items
      .map(
        (i) =>
          `<div class="cart-item"><h3>${escape(i.name)}</h3><p>${escape(i.veg_type)} · Spice ${i.spice_level}/5${i.allergens.length ? " · " + escape(i.allergens.join(", ")) : ""}</p><div class="item-bottom"><div class="quantity"><button data-quantity="${i.quantity - 1}" data-dish="${i.dish_id}" aria-label="Remove one ${escape(i.name)}">−</button><span>${i.quantity}</span><button data-quantity="${i.quantity + 1}" data-dish="${i.dish_id}" aria-label="Add one ${escape(i.name)}">+</button></div><strong>${rupees(i.subtotal)}</strong></div></div>`,
      )
      .join("");
    $("#total").textContent = rupees(c.total);
    $("#eta").textContent = c.policy_issues?.length
      ? c.policy_issues.map((i) => i.message).join(" ")
      : `◷ About ${c.eta_minutes} min${c.location_is_estimate ? " · City-centre estimate" : ""}`;
    $$("[data-quantity]").forEach(
      (b) =>
        (b.onclick = async () => {
          try {
            await api("/api/tools/update_cart", {
              dish_id: b.dataset.dish,
              quantity: Number(b.dataset.quantity),
            });
            await refreshCart();
          } catch (e) {
            toast(e.message);
          }
        }),
    );
  } else
    $("#cart-items").innerHTML =
      '<div class="empty-cart"><div class="empty-bowl">◡</div><h3>Great things<br>are on the menu.</h3><p>Your picks will appear here.<br>Let’s find you something good.</p></div>';
  return c;
}
$("#clear-cart").onclick = async () => {
  try {
    await api("/api/tools/clear_cart", {});
    await refreshCart();
  } catch (e) {
    toast(e.message);
  }
};
$("#review").onclick = () => send("Preview my cart");
function addMessage(role, text) {
  const el = document.createElement("div");
  el.className = role + " message";
  if (role === "assistant") {
    const icon = document.createElement("span");
    icon.className = "message-star";
    icon.textContent = "✦";
    el.append(icon);
  }
  const body = document.createElement("div"),
    p = document.createElement("p");
  p.textContent = text;
  body.append(p);
  el.append(body);
  $("#chat").append(el);
  scrollChat();
  return el;
}
function scrollChat() {
  $("#chat").scrollTop = $("#chat").scrollHeight;
}
async function readSSE(response, onEvent) {
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    let end;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = block
        .split("\n")
        .find((x) => x.startsWith("event:"))
        ?.slice(6)
        .trim();
      const data = block
        .split("\n")
        .filter((x) => x.startsWith("data:"))
        .map((x) => x.slice(5).trim())
        .join("\n");
      if (event && data) onEvent(event, JSON.parse(data));
    }
    if (done) break;
  }
}
async function send(text) {
  if (busy || !text.trim()) return;
  if (!token) {
    showProfile();
    return;
  }
  busy = true;
  $("#busy").hidden = false;
  $("#send").disabled = true;
  $$(".confirm-button").forEach((b) => b.remove());
  addMessage("user", text);
  $("#message").value = "";
  const trace = document.createElement("details");
  trace.className = "tool-trace";
  const summary = document.createElement("summary");
  summary.textContent = "Checking your preferences";
  trace.append(summary);
  const pre = document.createElement("pre");
  trace.append(pre);
  $("#chat").append(trace);
  let calls = 0,
    hasReply = false,
    streamedBubble = null;
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message: text }),
    });
    if (!response.ok) {
      const e = await response.json();
      throw new Error(e.message || "Chat failed");
    }
    await readSSE(response, (event, d) => {
      if (event === "provider_wait")
        $("#busy").textContent =
          `✦ Free model quota: waiting ${Math.ceil(d.wait_ms / 1000)} seconds…`;
      if (event === "tool_start") {
        $("#busy").textContent = "✦ Genie is checking the details…";
        calls++;
        summary.textContent = `${calls} tool calls · ${d.name.replaceAll("_", " ")}`;
        pre.textContent += `→ ${d.name} ${JSON.stringify(d.args)}\n`;
        scrollChat();
      }
      if (event === "tool_end") {
        pre.textContent += `${d.error ? "BLOCKED" : "✓"} ${d.name}\n`;
        refreshCart().catch(() => {});
      }
      if (event === "guardrail") {
        const div = document.createElement("div");
        div.className = "guardrail";
        div.textContent = "Safety check: " + d.message;
        $("#chat").append(div);
      }
      if (event === "text_delta") {
        if (!streamedBubble) streamedBubble = addMessage("assistant", "");
        streamedBubble.querySelector("p").textContent += d.text;
        scrollChat();
      }
      if (event === "reply") {
        hasReply = true;
        if (streamedBubble)
          streamedBubble.querySelector("p").textContent = d.text;
        else addMessage("assistant", d.text);
        if (voice && "speechSynthesis" in window) {
          const u = new SpeechSynthesisUtterance(d.text);
          u.lang = "en-IN";
          speechSynthesis.speak(u);
        }
      }
      if (event === "error") throw new Error(d.message);
      if (event === "done") {
        summary.textContent = `${calls} tool calls · ${(d.metrics.latency_ms / 1000).toFixed(1)}s · ${d.mode}`;
        if (d.preview) {
          const receipt = document.createElement("details");
          receipt.className = "tool-trace";
          const heading = document.createElement("summary");
          heading.textContent = "✧ Why this order passes your rules";
          receipt.append(heading);
          const proof = document.createElement("pre");
          proof.textContent = JSON.stringify(d.preview.safety_receipt, null, 2);
          receipt.append(proof);
          $("#chat").append(receipt);
          const b = document.createElement("button");
          b.className = "confirm-button";
          b.textContent =
            d.kind === "high_value"
              ? "Approve high-value order"
              : "Yes, place this order ↗";
          b.onclick = () =>
            send(d.kind === "high_value" ? "yes, approve high value" : "yes");
          $("#chat").append(b);
        }
        if (d.order) track(d.order);
        scrollChat();
      }
    });
    if (!hasReply)
      throw new Error("The connection ended before a reply. Please try again.");
  } catch (e) {
    addMessage("assistant", e.message);
  } finally {
    busy = false;
    $("#busy").hidden = true;
    $("#send").disabled = false;
    await refreshCart().catch(() => {});
    scrollChat();
  }
}
$("#chat-form").onsubmit = (e) => {
  e.preventDefault();
  send($("#message").value);
};
$("#message").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    send(e.target.value);
  }
};
$$("[data-prompt]").forEach((b) => (b.onclick = () => send(b.dataset.prompt)));
async function track(order) {
  tracker?.abort();
  tracker = new AbortController();
  $("#order-tracker").hidden = false;
  renderOrder(order);
  try {
    const r = await fetch(`/api/orders/${order.id}/events`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: tracker.signal,
    });
    if (!r.ok) throw new Error("Tracking unavailable");
    await readSSE(r, (_event, d) => renderOrder(d.order));
  } catch (e) {
    if (e.name !== "AbortError") toast(e.message);
  }
}
function renderOrder(o) {
  const statuses = [
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ],
    step = statuses.indexOf(o.status);
  $("#order-tracker").innerHTML =
    `<div class="order-card"><div class="eyebrow">YOUR MEAL, IN MOTION</div><h3>${o.status === "DELIVERED" ? "Good food has arrived." : o.status === "CANCELLED" ? "Order cancelled." : "Something good is coming."}</h3><p>${escape(o.items.map((i) => `${i.quantity} · ${i.name}`).join(", "))}<br>${rupees(o.total)} · #${escape(o.id.slice(0, 8))}</p><div class="order-progress"><div class="progress-${Math.max(0, step + 1)}"></div></div><div class="order-status">${escape(o.status.replaceAll("_", " "))} · Demo simulation</div></div>`;
}
$("#orders-nav").onclick = async () => {
  try {
    const h = await api("/api/orders");
    if (!h.orders.length) {
      toast("Your first great meal is still ahead.");
      return;
    }
    h.orders.forEach((o) =>
      addMessage(
        "assistant",
        `Order #${o.id.slice(0, 8)} · ${o.status.replaceAll("_", " ")} · ${rupees(o.total)}\n${o.items.map((i) => `${i.quantity} · ${i.name}`).join(", ")}`,
      ),
    );
    track(h.orders[0]);
    $(".genie-panel").scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    toast(e.message);
  }
};
$("#discover-nav").onclick = () =>
  $(".discover").scrollIntoView({ behavior: "smooth" });
$("#voice-toggle").onclick = () => {
  voice = !voice;
  $("#voice-toggle").classList.toggle("active", voice);
  toast(voice ? "Voice replies on" : "Voice replies off");
};
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Speech) {
  $("#mic").onclick = () => {
    const recognition = new Speech();
    recognition.lang = "en-IN";
    recognition.onresult = (e) => {
      $("#message").value = e.results[0][0].transcript;
    };
    recognition.onerror = () =>
      toast("Microphone unavailable. You can type your request.");
    recognition.start();
    toast("Listening…");
  };
} else $("#mic").hidden = true;
(async () => {
  try {
    const health = await api("/api/health");
    $("#mode-label").textContent =
      health.mode === "llm" ? "Genie is online" : "Offline demo · no LLM";
    if (token) {
      await load();
      const h = await api("/api/messages");
      h.messages.forEach((m) => addMessage(m.role, m.content));
      const o = await api("/api/orders");
      if (o.orders.length) track(o.orders[0]);
    } else $("#onboarding").showModal();
  } catch (e) {
    toast(e.message);
    if (!$("#onboarding").open) $("#onboarding").showModal();
  }
})();
