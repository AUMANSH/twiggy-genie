import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  Copy,
  Plus,
  Search,
  Star,
  UsersRound,
  X,
} from "lucide-react";
import { request, rupees, diets, allergyNames } from "./client";

export function Group({ state, setState, link, close, preferences, review }) {
  const dialog = useRef();
  const [view, setView] = useState(null),
    [restaurants, setRestaurants] = useState([]),
    [loaded, setLoaded] = useState(false),
    [selected, select] = useState(state.cart.restaurant_id || "");
  const [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [note, setNote] = useState(""),
    [copied, setCopied] = useState(false);
  const invite = link || state.group?.invite;
  const url = location.origin + "/#group=" + invite;
  const isHost = invite === state.group?.invite && !!invite;
  const count = view?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const lower = query.trim().toLowerCase();
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (busy) return;
    let live = true,
      timer;
    async function refresh() {
      try {
        if (invite) {
          const data = await request("group/view", { invite });
          if (live) setView(data);
        } else {
          const { restaurants } = await request("restaurants");
          if (live) {
            setRestaurants(
              restaurants.filter(
                (r) =>
                  !state.cart.restaurant_id ||
                  state.cart.restaurant_id === r.id,
              ),
            );
            setLoaded(true);
          }
        }
      } catch (e) {
        if (live) {
          setError(e.message);
          if (e.status === 410) {
            setView(null);
            return;
          }
        }
      }
      if (live && invite) timer = setTimeout(refresh, 9000);
    }
    refresh();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [busy, invite]);
  async function perform(op) {
    setError("");
    setNote("");
    setBusy(true);
    try {
      await op();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function start() {
    const data = await request("group", { restaurant_id: selected });
    setQuery("");
    setState(data);
  }
  async function end() {
    setState(await request("group", undefined, "DELETE"));
    close();
  }
  async function add(d) {
    const data = await request("group/add", {
      invite,
      dish_id: d.id,
      quantity: 1,
      name: name.trim() || "Guest",
    });
    setView(data);
    setNote("Added " + d.name + " to the group cart.");
    if (isHost) setState(await request("me"));
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2800);
    } catch {
      const input = dialog.current.querySelector("[readonly]");
      input.select();
      setNote("Copy the selected link to share.");
    }
  }
  const visible =
    view?.menu.filter((d) => d.name.toLowerCase().includes(lower)) || [];
  const matches = restaurants.filter((r) =>
    (r.name + " " + r.cuisine).toLowerCase().includes(lower),
  );
  const chosen = matches.find((r) => r.id === selected);
  return (
    <dialog
      ref={dialog}
      className="group-dialog"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <section>
        <div className="between">
          <h2>
            <UsersRound size={22} />
            {invite
              ? isHost
                ? "Your group order"
                : "Join group order"
              : "Start a group order"}
          </h2>
          <button className="icon" aria-label="Close group" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!invite ? (
          <>
            <p>
              Choose one restaurant in {state.profile.city}. Friends with your
              link can add dishes within your limits for two hours. Only you can
              check out.
            </p>
            <label className="search-field">
              <Search size={16} />
              <input
                placeholder="Find a restaurant or cuisine"
                aria-label="Find a restaurant"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="group-options">
              {matches.map((r) => (
                <button
                  className="group-row"
                  key={r.id}
                  aria-pressed={r.id === selected}
                  onClick={() => select(r.id)}
                >
                  <span>
                    <b>{r.name}</b>
                    <small>
                      {r.cuisine} · from {rupees(r.min_price)}
                    </small>
                  </span>
                  <span>
                    <Star size={14} />
                    {r.rating}
                    {r.id === selected ? (
                      <Check size={18} />
                    ) : (
                      <ChevronRight size={16} />
                    )}
                  </span>
                </button>
              ))}
              {!matches.length && !error && (
                <p>
                  {!loaded
                    ? "Looking for matching restaurants…"
                    : restaurants.length
                      ? "No matches. Try another restaurant or cuisine."
                      : "No open restaurants match your preferences and budget."}
                </p>
              )}
            </div>
            <button
              className="primary wide"
              onClick={() => perform(start)}
              disabled={!chosen || busy}
            >
              Create invite link
            </button>
          </>
        ) : (
          <>
            {isHost && (
              <>
                <p>
                  Anyone with this link can see the shared items and add dishes.
                  Keep it within your group.
                </p>
                <div className="share-link">
                  <input
                    readOnly
                    aria-label="Group invite link"
                    value={url}
                    onFocus={(e) => e.target.select()}
                  />
                  <button onClick={copy} className="primary">
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    {copied ? "Copied" : "Copy link"}
                  </button>
                </div>
              </>
            )}
            {view ? (
              <>
                <div className="group-summary">
                  <div className="between">
                    <b>{view.restaurant}</b>
                    <b>{rupees(view.total)}</b>
                  </div>
                  <small>
                    {view.city} · {rupees(view.remaining)} left · Link ends at{" "}
                    {new Date(view.until).toLocaleTimeString("en-IN", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </small>
                  {view.items.length > 0 && (
                    <details>
                      <summary>
                        {count} {count === 1 ? "item" : "items"} in the shared
                        cart
                      </summary>
                      {view.items.map((i, index) => (
                        <div className="between" key={index}>
                          <span>
                            {i.quantity} × {i.name}
                          </span>
                          <span>{rupees(i.subtotal)}</span>
                        </div>
                      ))}
                    </details>
                  )}
                  {view.recent[0] && (
                    <small>
                      Last added by {view.recent[0].by} · {view.recent[0].dish}
                    </small>
                  )}
                </div>
                {!isHost && (
                  <>
                    <p>
                      Only the host places the order. Choose dishes for yourself
                      using your own preferences.
                    </p>
                    <div className="between member">
                      <input
                        placeholder="Your nickname (optional)"
                        aria-label="Your nickname"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        maxLength={24}
                      />
                      <button className="quiet" onClick={preferences}>
                        {diets[state.profile.diet]} · Edit
                      </button>
                    </div>
                  </>
                )}
                <label className="search-field">
                  <Search size={16} />
                  <input
                    placeholder="Search the shared menu"
                    aria-label="Search the shared menu"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                {note && (
                  <div className="group-note" role="status">
                    {note}
                  </div>
                )}
                <div className="group-options">
                  {visible.map((d) => (
                    <button
                      className="group-row"
                      key={d.id}
                      disabled={busy}
                      aria-label={"Add " + d.name + " " + d.id}
                      onClick={() => perform(() => add(d))}
                    >
                      <span>
                        <b>
                          <span className={"dot " + d.veg_type} />
                          {d.name}
                        </b>
                        <small>
                          Spice {d.spice_level}/5 ·{" "}
                          {d.allergens.length
                            ? "Contains " +
                              d.allergens.map((a) => allergyNames[a]).join(", ")
                            : "No listed allergens"}
                        </small>
                      </span>
                      <span>
                        {rupees(d.price)}
                        <Plus size={17} />
                      </span>
                    </button>
                  ))}
                  {!visible.length && (
                    <p>
                      No other matches within the shared budget and both sets of
                      preferences.
                    </p>
                  )}
                </div>
              </>
            ) : (
              !error && <p>Opening shared cart…</p>
            )}
            {isHost ? (
              <div className="between group-actions">
                <button
                  disabled={busy}
                  className="quiet"
                  onClick={() => perform(end)}
                >
                  End sharing
                </button>
                <button
                  disabled={busy || !view?.items.length}
                  className="primary"
                  onClick={review}
                >
                  Review cart
                </button>
              </div>
            ) : (
              <button className="primary wide" onClick={close}>
                Done
              </button>
            )}
          </>
        )}
      </section>
    </dialog>
  );
}
