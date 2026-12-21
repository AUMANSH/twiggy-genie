import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  Clock3,
  Leaf,
  MapPin,
  Minus,
  Pencil,
  Plus,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  UsersRound,
  Wallet,
  X,
} from "lucide-react";
import {
  request,
  diets,
  cities,
  allergyNames,
  rupees,
  statuses,
  active,
} from "./client";
export function Art({ bag = false, small = false }) {
  return (
    <span
      className={"art " + (bag ? "bag " : "") + (small ? "small" : "")}
      aria-hidden="true"
    />
  );
}
export function Photo({ index }) {
  return (
    <span
      className="photo"
      style={{ "--col": index % 3, "--row": Math.floor(index / 3) }}
    />
  );
}
export function Tracking({ order, send, disabled }) {
  const step = Object.keys(statuses).indexOf(order.status);
  return (
    <div className="tracking">
      <div className="between">
        <strong>{statuses[order.status]}</strong>
        <small>{order.order_id}</small>
      </div>
      <div className="track-bars">
        {step !== 5 &&
          Array.from({ length: 5 }, (_, i) => (
            <span key={i} className={step >= i ? "reached" : ""} />
          ))}
      </div>
      <div>
        {order.restaurant_name} · {rupees(order.total)}
      </div>
      <p>{order.items.map((d) => d.quantity + " × " + d.name).join(", ")}</p>
      {step < 3 && (
        <button
          disabled={disabled}
          className="quiet"
          onClick={() => send("Cancel order " + order.order_id)}
        >
          Cancel order
        </button>
      )}
    </div>
  );
}
export function Cart({ state, open, send, busy, mobile, close }) {
  const { cart, profile } = state;
  const items = cart.items;
  const edit = (d, n) =>
    send(
      n ? "Set " + d.id + " to " + n : "Remove " + d.id,
      n ? "Make " + d.name + " × " + n : "Remove " + d.name,
      false,
    );
  return (
    <>
      {mobile && (
        <button className="scrim" aria-label="Close cart" onClick={close} />
      )}
      <aside className={mobile ? "shown" : ""}>
        <div className="cart-head">
          <ShoppingBag size={22} />
          <h2>Your cart</h2>
          <span className="count">
            {items.reduce((n, d) => n + d.quantity, 0)}
          </span>
          {items.length > 0 && (
            <button
              className="quiet clear"
              onClick={() => send("Clear cart", null, false)}
              disabled={busy}
            >
              Clear
            </button>
          )}
          <button className="icon mobile" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        {state.group && (
          <button className="sharing" onClick={() => open("group")}>
            <UsersRound size={18} />
            <span>
              <b>{state.group.restaurant}</b>
              <small>
                {state.group.recent.length
                  ? state.group.recent[0].by +
                    " added " +
                    state.group.recent[0].dish
                  : "Share the link to invite friends"}
              </small>
            </span>
            <ChevronRight size={17} />
          </button>
        )}
        {items.length ? (
          <div className="cart-list">
            <div className="between restaurant">
              <b>{cart.restaurant_name}</b>
              <small>
                <Clock3 size={14} />
                {cart.eta_minutes} min
              </small>
            </div>
            {items.map((d) => (
              <div className="line" key={d.id}>
                <div className="between">
                  <b>
                    <span className={"dot " + d.veg_type} />
                    {d.name}
                  </b>
                  <b>{rupees(d.subtotal)}</b>
                </div>
                <div className="between">
                  <small>{rupees(d.price)} each</small>
                  <div className="stepper">
                    <button
                      disabled={busy}
                      aria-label={"Remove one " + d.name}
                      onClick={() => edit(d, d.quantity - 1)}
                    >
                      {d.quantity > 1 ? <Minus /> : <Trash2 />}
                    </button>
                    {d.quantity}
                    <button
                      disabled={busy}
                      aria-label={"Add one " + d.name}
                      onClick={() => edit(d, d.quantity + 1)}
                    >
                      <Plus />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            <div className="between total">
              Total <b>{rupees(cart.total)}</b>
            </div>
            <button
              className="primary wide"
              disabled={busy}
              onClick={() => send("Review cart")}
            >
              Review cart <ChevronRight size={18} />
            </button>
          </div>
        ) : (
          <div className="empty">
            <Art bag />
            <h3>Your cart is empty</h3>
            <p>
              Tell Genie what you’re craving
              <br />
              to get started.
            </p>
          </div>
        )}
        <div className="prefs">
          <div className="between">
            <h3>
              <SlidersHorizontal size={17} />
              My preferences
            </h3>
            <button
              className="quiet inline"
              onClick={() => open("preferences")}
              disabled={busy}
            >
              <Pencil size={13} />
              Edit
            </button>
          </div>
          <div className="pref">
            <span className="green">
              <Leaf />
            </span>
            {diets[profile.diet]}
          </div>
          <div className="pref">
            <span className="orange">
              <Wallet />
            </span>
            {rupees(profile.budget)} budget
          </div>
          <div className="pref">
            <span className="blue">
              <ShieldCheck />
            </span>
            {profile.allergens.length
              ? "Avoid " +
                profile.allergens.map((a) => allergyNames[a]).join(", ")
              : "No allergies set"}
          </div>
        </div>
      </aside>
    </>
  );
}
export function Dialog({ panel, setPanel, state, done, send, busy }) {
  const [credential, setCredential] = useState(""),
    [revoked, setRevoked] = useState(false);
  async function manage(revoke) {
    setSaving(true);
    setError("");
    try {
      const { token } = await request(
        "auth/token",
        {},
        revoke ? "DELETE" : "POST",
      );
      setCredential(token);
      setRevoked(revoke);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }
  const [input, setInput] = useState(state.profile),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const close = () => setPanel("");
  function field(key, value) {
    setInput({ ...input, [key]: value });
  }
  const auth = ["signup", "login"].includes(panel);
  const signup = panel === "signup";
  const titles = {
    preferences: "My preferences",
    location: "Delivery address",
    orders: "Your orders",
    signup: "Create your account",
    login: "Sign in",
    account: "Your account",
    reset: "Start a new chat?",
  };
  async function submit(e) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      if (auth) {
        const { email, password } = Object.fromEntries(
          new FormData(e.currentTarget),
        );
        const data = await request("auth/" + panel, {
          email,
          password,
          ...(signup ? { profile: state.profile } : {}),
        });
        done(data, true);
      } else if (panel === "account") {
        await request("auth/logout", {});
        done(await request("guest", {}), true);
      } else if (panel === "reset") {
        done(await request("cart", undefined, "DELETE"), true);
      } else {
        const copy = { ...input, budget: Number(input.budget) };
        for (const k of ["lat", "lng"])
          copy[k] =
            input[k] == null || input[k] === "" ? null : Number(input[k]);
        if ((copy.lat === null) !== (copy.lng === null))
          throw new Error(
            "Enter both latitude and longitude, or leave both empty.",
          );
        done(await request("profile", copy, "PATCH"));
      }
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="between">
          <h2>{titles[panel]}</h2>
          <button className="icon" onClick={close} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        {panel === "orders" ? (
          <>
            <p>Simulated deliveries · no payment is taken</p>
            {!state.orders.length ? (
              <div className="no-orders">
                <ReceiptText />
                <h3>No orders yet</h3>
                <p>Confirmed orders will appear here.</p>
              </div>
            ) : (
              state.orders.map((o) => (
                <Tracking
                  key={o.order_id}
                  order={o}
                  send={send}
                  disabled={busy}
                />
              ))
            )}
            {state.orders.some((o) => o.status !== "CANCELLED") && (
              <button
                className="primary wide"
                onClick={() => send("Reorder my usual")}
              >
                Reorder my usual
              </button>
            )}
          </>
        ) : (
          <form onSubmit={submit}>
            {auth && (
              <>
                <p>
                  {signup
                    ? "Save your preferences and start with a new cart."
                    : "Welcome back. Open your saved cart and orders."}
                </p>
                <label>
                  Email
                  <input
                    required
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                  />
                </label>
                <label>
                  Password
                  <input
                    required
                    type="password"
                    name="password"
                    minLength={10}
                    maxLength={128}
                    autoComplete={signup ? "new-password" : "current-password"}
                    placeholder="At least 10 characters"
                  />
                </label>
              </>
            )}
            {panel === "account" && (
              <>
                <p>Signed in as {state.email}</p>
                <div className="preview">
                  <h3>Connect an MCP client</h3>
                  <p>
                    Use Streamable HTTP at {location.origin}/mcp. A new bearer
                    token replaces the previous one and expires in 7 days. It
                    grants access to your cart, delivery address and orders.
                  </p>
                  {credential && (
                    <label>
                      Copy this private token now
                      <input
                        readOnly
                        type="password"
                        value={credential}
                        onFocus={(e) => e.target.select()}
                      />
                      <button
                        type="button"
                        className="quiet"
                        onClick={() =>
                          navigator.clipboard
                            .writeText(credential)
                            .then((e) => setError("Token copied."))
                            .catch(() =>
                              setError(
                                "Select the token and copy it manually.",
                              ),
                            )
                        }
                      >
                        Copy token
                      </button>
                    </label>
                  )}
                  {revoked && <p>Token revoked.</p>}
                  <div className="between">
                    <button
                      type="button"
                      className="quiet wide"
                      disabled={saving}
                      onClick={() => manage(false)}
                    >
                      New token
                    </button>
                    <button
                      type="button"
                      className="quiet wide"
                      disabled={saving}
                      onClick={() => manage(true)}
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              </>
            )}
            {panel === "reset" && (
              <p>
                This clears the chat and current cart. Your orders and
                preferences stay saved.
              </p>
            )}
            {panel === "preferences" && (
              <>
                <label>
                  Diet
                  <select
                    value={input.diet}
                    onChange={(e) => field("diet", e.target.value)}
                  >
                    {Object.entries(diets).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Order budget (₹)
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    required
                    value={input.budget}
                    onChange={(e) => field("budget", e.target.value)}
                  />
                </label>
                <label>Allergens to avoid</label>
                <div className="choices">
                  {Object.entries(allergyNames).map(([key, v]) => {
                    const selected = input.allergens.includes(key);
                    return (
                      <button
                        type="button"
                        aria-pressed={selected}
                        key={key}
                        onClick={() =>
                          field(
                            "allergens",
                            selected
                              ? input.allergens.filter((x) => x !== key)
                              : [...input.allergens, key],
                          )
                        }
                      >
                        {selected && <Check size={14} />}
                        {v}
                      </button>
                    );
                  })}
                </div>
                <p>
                  Based on menu labels. Cross-contact information is
                  unavailable. Incompatible carts are cleared when you save.
                </p>
              </>
            )}
            {panel === "location" && (
              <>
                <label>
                  City
                  <select
                    value={input.city}
                    onChange={(e) =>
                      setInput({
                        ...input,
                        city: e.target.value,
                        address: "City centre",
                        lat: "",
                        lng: "",
                      })
                    }
                  >
                    {cities.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Address
                  <input
                    required
                    maxLength={180}
                    value={input.address}
                    onChange={(e) => field("address", e.target.value)}
                  />
                </label>
                <div className="coords">
                  {["lat", "lng"].map((k) => (
                    <label key={k}>
                      {k === "lat" ? "Latitude" : "Longitude"}
                      <input
                        value={input[k] ?? ""}
                        type="number"
                        min={k === "lat" ? -90 : -180}
                        max={k === "lat" ? 90 : 180}
                        step="any"
                        placeholder="Optional"
                        onChange={(e) => field(k, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
                <p>
                  Delivery estimates use these coordinates or the city centre.
                  Changing cities clears the cart.
                </p>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="primary wide" disabled={saving}>
              {saving
                ? "Saving…"
                : auth
                  ? signup
                    ? "Sign up"
                    : "Sign in"
                  : panel === "account"
                    ? "Sign out"
                    : panel === "reset"
                      ? "Start new chat"
                      : "Save changes"}
            </button>
            {auth && (
              <button
                type="button"
                className="quiet wide"
                onClick={() => setPanel(signup ? "login" : "signup")}
              >
                {signup
                  ? "Already registered? Sign in"
                  : "New to Twiggy? Create account"}
              </button>
            )}
          </form>
        )}
      </section>
    </dialog>
  );
}
