import {
  buildKmzBlob,
  escapeHtml,
  prepareOriginalImageAsset,
  resizeImageToBlob
} from "./kmz.js?v=6";

/**
 * Account UI: email + password sign-in, registration, password reset by email,
 * password change, saving trips and listing them.
 *
 * The server (auth.php) is the source of truth. Every state-changing request
 * carries the CSRF token returned by action=status.
 */
export function initAccountSystem({ getActivePhotos, isConnectPathChecked, onLoadSavedKmz }) {
  const state = { user: null, csrf: null, billing: null };
  let mode = "login"; // 'login' | 'register' | 'forgot'

  /* ---------------------------------------------------------- elements -- */
  const userBadge = document.getElementById("userBadge");
  const accountAvatar = document.getElementById("accountAvatar");
  const accountMenuEmail = document.getElementById("accountMenuEmail");
  const accountDropdown = document.getElementById("accountDropdown");
  const openAuthModalBtn = document.getElementById("openAuthModalBtn");
  const openMyTripsBtn = document.getElementById("openMyTripsBtn");
  const openBillingBtn = document.getElementById("openBillingBtn");
  const downloadKmzMenu = document.getElementById("downloadKmzMenu");
  const downloadOriginalKmzBtn = document.getElementById("downloadOriginalKmzBtn");
  const loginForOriginalBtn = document.getElementById("loginForOriginalBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  const openSaveModalBtn = document.getElementById("openSaveModalBtn");

  const verifyBanner = document.getElementById("verifyBanner");
  const resendVerifyBtn = document.getElementById("resendVerifyBtn");

  const authModal = document.getElementById("authModal");
  const tabLoginBtn = document.getElementById("tabLoginBtn");
  const tabRegisterBtn = document.getElementById("tabRegisterBtn");
  const authModalHeading = document.getElementById("authModalHeading");
  const authModalSubtext = document.getElementById("authModalSubtext");

  const authEmailGroup = document.getElementById("authEmailGroup");
  const authEmailInput = document.getElementById("authEmailInput");
  const authPasswordGroup = document.getElementById("authPasswordGroup");
  const authPasswordLabel = document.getElementById("authPasswordLabel");
  const authPasswordInput = document.getElementById("authPasswordInput");

  const forgotPasswordRow = document.getElementById("forgotPasswordRow");
  const forgotPasswordLink = document.getElementById("forgotPasswordLink");

  const authErrorBox = document.getElementById("authErrorBox");
  const authErrorMsg = document.getElementById("authErrorMsg");
  const authNoticeBox = document.getElementById("authNoticeBox");
  const authNoticeMsg = document.getElementById("authNoticeMsg");

  const closeAuthModalBtn = document.getElementById("closeAuthModalBtn");
  const submitAuthBtn = document.getElementById("submitAuthBtn");

  const billingModal = document.getElementById("billingModal");
  const billingStatusText = document.getElementById("billingStatusText");
  const billingUsageBox = document.getElementById("billingUsageBox");
  const billingUsageLabel = document.getElementById("billingUsageLabel");
  const billingUsageBar = document.getElementById("billingUsageBar");
  const billingOfferings = document.getElementById("billingOfferings");
  const subscribeProBtn = document.getElementById("subscribeProBtn");
  const buyLifetimeProBtn = document.getElementById("buyLifetimeProBtn");
  const manageBillingBtn = document.getElementById("manageBillingBtn");
  const closeBillingBtn = document.getElementById("closeBillingBtn");
  const billingMessage = document.getElementById("billingMessage");

  const saveModal = document.getElementById("saveModal");
  const closeSaveModalBtn = document.getElementById("closeSaveModalBtn");
  const lockedDirDisplay = document.getElementById("lockedDirDisplay");
  const tripNameInput = document.getElementById("tripNameInput");
  const saveImageQualitySelect = document.getElementById("saveImageQuality");
  const saveQualityHelp = document.getElementById("saveQualityHelp");
  const originalQualityOption = saveImageQualitySelect.querySelector('option[value="original"]');
  const saveKmzOnlyBtn = document.getElementById("saveKmzOnlyBtn");
  const saveImagesOnlyBtn = document.getElementById("saveImagesOnlyBtn");
  const shareResultBox = document.getElementById("shareResultBox");
  const generatedShareUrl = document.getElementById("generatedShareUrl");
  const copySavedUrlBtn = document.getElementById("copySavedUrlBtn");
  const downloadHostedKmzLink = document.getElementById("downloadHostedKmzLink");

  const myTripsModal = document.getElementById("myTripsModal");
  const closeMyTripsBtn = document.getElementById("closeMyTripsBtn");
  const myTripsDirLabel = document.getElementById("myTripsDirLabel");
  const myTripsList = document.getElementById("myTripsList");

  /* ----------------------------------------------------------- helpers -- */
  function openModal(el) {
    el.classList.add("open");
    el.style.display = "flex";
  }

  function closeModal(el) {
    el.classList.remove("open");
    el.style.display = "none";
  }

  function clearFeedback() {
    authErrorBox.style.display = "none";
    authNoticeBox.style.display = "none";
  }

  function showError(message) {
    authErrorMsg.textContent = message;
    authErrorBox.style.display = "block";
    authNoticeBox.style.display = "none";
  }

  function showNotice(message) {
    authNoticeMsg.textContent = message;
    authNoticeBox.style.display = "block";
    authErrorBox.style.display = "none";
  }

  /**
   * POST to auth.php with the CSRF token and parse the JSON response.
   */
  async function api(action, fields = {}) {
    const body = new FormData();
    body.append("action", action);
    Object.entries(fields).forEach(([key, value]) => body.append(key, value ?? ""));

    const headers = state.csrf ? { "X-CSRF-Token": state.csrf } : {};
    const res = await fetch("auth.php", {
      method: "POST",
      body,
      headers,
      credentials: "same-origin",
    });

    const rawText = await res.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error(`Server returned HTTP ${res.status} (non-JSON).`);
    }

    if (!res.ok || !data.success) {
      const err = new Error(data.error || "Request failed");
      err.code = data.error_code || "";
      err.status = res.status;
      throw err;
    }

    if (data.csrf) state.csrf = data.csrf;
    return data;
  }

  function applyStatus(data) {
    if (data.csrf) state.csrf = data.csrf;
    state.user = data.logged_in
      ? {
          email: data.email || "",
          folderSlug: data.folder_slug || "",
          verified: Boolean(data.email_verified),
        }
      : null;
    if (!state.user) state.billing = null;
    updateUI();
  }

  function showBillingMessage(message, kind = "info") {
    billingMessage.textContent = message;
    billingMessage.style.display = "block";
    billingMessage.style.background = kind === "error" ? "#fce8e6" : "#e8f0fe";
    billingMessage.style.border = kind === "error" ? "1px solid #f5c2c7" : "1px solid #c6dafc";
    billingMessage.style.color = kind === "error" ? "#c5221f" : "#174ea6";
  }

  function renderBilling() {
    if (!state.user) {
      billingStatusText.textContent = "Sign in and confirm your email to view plans or purchase Pro.";
      billingUsageBox.style.display = "none";
      billingOfferings.style.display = "none";
      manageBillingBtn.style.display = "none";
      return;
    }

    const billing = state.billing;
    if (!billing) {
      billingStatusText.textContent = state.user.verified
        ? "Loading your plan and storage…"
        : "Confirm your email address before purchasing a plan.";
      billingUsageBox.style.display = "none";
      billingOfferings.style.display = "none";
      manageBillingBtn.style.display = "none";
      return;
    }

    const used = Number(billing.storage_used_bytes || 0);
    const quota = Number(billing.storage_quota_bytes || 0);
    const percent = quota > 0 ? Math.min(100, (used / quota) * 100) : 0;
    billingUsageBox.style.display = "block";
    billingUsageLabel.textContent = `${billing.storage_used_label} / ${billing.storage_quota_label}`;
    billingUsageBar.style.width = `${percent.toFixed(1)}%`;
    billingUsageBar.style.background = percent >= 90 ? "#d93025" : "#1a73e8";

    if (billing.is_pro) {
      if (billing.lifetime_pro) {
        billingStatusText.textContent = "Lifetime Pro is active on your account.";
      } else {
        const status = billing.subscription_status || "active";
        const end = billing.period_end_label ? ` (current period ends ${billing.period_end_label})` : "";
        billingStatusText.textContent =
          `Pro subscription: ${status}${end}. Buying Lifetime Pro will not cancel this subscription.`;
      }
    } else {
      billingStatusText.textContent =
        `Free plan: ${billing.storage_quota_label} storage; images up to ${billing.image_max_label}. Pro includes 20 GB storage and images up to 64 MB.`;
      if (state.user.verified && !billing.checkout_subscription_ready && !billing.checkout_lifetime_ready) {
        billingStatusText.textContent += " Paid checkout is not configured yet.";
      }
    }

    const canShowSubscription = Boolean(billing.checkout_subscription_ready) && !billing.subscription_active;
    const canShowLifetime = Boolean(billing.checkout_lifetime_ready) && !billing.lifetime_pro;
    billingOfferings.style.display =
      state.user.verified && !billing.lifetime_pro && (canShowSubscription || canShowLifetime) ? "flex" : "none";
    subscribeProBtn.style.display = canShowSubscription ? "inline-block" : "none";
    buyLifetimeProBtn.style.display = canShowLifetime ? "inline-block" : "none";
    manageBillingBtn.style.display = billing.stripe_customer ? "inline-block" : "none";
  }

  async function refreshBillingStatus() {
    if (!state.user) {
      state.billing = null;
      renderBilling();
      return null;
    }

    const res = await fetch("billing.php?action=status", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const raw = await res.text();
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(`Billing status returned HTTP ${res.status} (non-JSON).`);
    }
    if (!res.ok || !data.success) {
      throw new Error(data.error || "Could not load billing status.");
    }

    if (data.csrf) state.csrf = data.csrf;
    state.billing = data.billing;
    renderBilling();
    updateSaveQualityAccess();
    return data.billing;
  }

  async function billingPost(action, fields = {}) {
    const formData = new FormData();
    formData.append("action", action);
    Object.entries(fields).forEach(([key, value]) => formData.append(key, value ?? ""));

    const headers = state.csrf ? { "X-CSRF-Token": state.csrf } : {};
    const res = await fetch("billing.php", {
      method: "POST",
      body: formData,
      headers,
      credentials: "same-origin",
    });
    const raw = await res.text();
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(`Billing request returned HTTP ${res.status} (non-JSON).`);
    }
    if (!res.ok || !data.success) {
      const error = new Error(data.error || "Billing request failed.");
      error.code = data.error_code || "";
      throw error;
    }
    return data;
  }

  function updateSaveQualityAccess() {
    const isSignedIn = Boolean(state.user);
    const canHostOriginals = isSignedIn && Boolean(state.billing && state.billing.is_pro);
    downloadOriginalKmzBtn.style.display = isSignedIn ? "block" : "none";
    loginForOriginalBtn.style.display = isSignedIn ? "none" : "block";
    originalQualityOption.hidden = !canHostOriginals;
    originalQualityOption.disabled = !canHostOriginals;

    if (!canHostOriginals && saveImageQualitySelect.value === "original") {
      saveImageQualitySelect.value = "compact";
    }

    if (!isSignedIn) {
      saveQualityHelp.textContent = "Sign in or register to unlock original-resolution mode. Compact images are available to everyone.";
    } else if (!state.billing) {
      saveQualityHelp.textContent = "Checking your plan… Original-resolution server hosting requires Pro.";
    } else if (!canHostOriginals) {
      saveQualityHelp.textContent = "Original-resolution server hosting is a Pro feature. Compact images are available on every plan; local original-quality downloads remain available.";
    } else if (saveImageQualitySelect.value === "original") {
      saveQualityHelp.textContent = "Original-resolution files use more storage. Save as KMZ to keep compact map thumbnails and stream full-size originals from your server when opened. Uploads remain subject to your Pro quota and the 64 MiB KMZ limit.";
    } else {
      saveQualityHelp.textContent = "Photos are resized before saving to reduce KMZ size and server storage.";
    }
  }

  function updateUI() {
    const user = state.user;
    document.documentElement.dataset.userSignedIn = user ? "true" : "false";
    if (user) {
      userBadge.textContent = user.email;
      userBadge.title = user.folderSlug ? `/trip/${user.folderSlug}/` : "";
      accountAvatar.textContent = (user.email || "U").trim().charAt(0).toUpperCase();
      accountAvatar.title = user.email;
      accountMenuEmail.textContent = user.email;

      openAuthModalBtn.style.display = "none";
      openMyTripsBtn.style.display = "inline-block";
      accountDropdown.style.display = "inline-block";
      verifyBanner.style.display = user.verified ? "none" : "flex";
    } else {
      openAuthModalBtn.style.display = "inline-block";
      openMyTripsBtn.style.display = "none";
      accountDropdown.open = false;
      accountDropdown.style.display = "none";
      verifyBanner.style.display = "none";
    }
    updateSaveQualityAccess();
    renderBilling();
  }

  document.addEventListener("click", (event) => {
    const menuItem = event.target.closest(".dropdown-item");
    if (menuItem) {
      const owner = menuItem.closest(".nav-dropdown");
      if (owner) owner.open = false;
    }
    document.querySelectorAll(".nav-dropdown[open]").forEach((dropdown) => {
      if (!dropdown.contains(event.target)) dropdown.open = false;
    });
  });

  function setMode(next) {
    mode = next;
    clearFeedback();

    tabLoginBtn.classList.toggle("secondary", next !== "login");
    tabRegisterBtn.classList.toggle("secondary", next !== "register");

    const showEmail = next === "login" || next === "register" || next === "forgot";
    authEmailGroup.style.display = showEmail ? "flex" : "none";
    authPasswordGroup.style.display = next === "forgot" ? "none" : "flex";
    forgotPasswordRow.style.display = next === "login" ? "block" : "none";

    if (next === "login") {
      authModalHeading.textContent = "Sign In";
      authModalSubtext.innerHTML =
        "Your saved .KMZ files and photos are stored in your private <code>/trip/&lt;your-folder&gt;/</code> directory.";
      authPasswordLabel.textContent = "Password";
      authPasswordInput.placeholder = "Enter your password";
      authPasswordInput.autocomplete = "current-password";
      submitAuthBtn.textContent = "Login";
    } else if (next === "register") {
      authModalHeading.textContent = "Create an Account";
      authModalSubtext.innerHTML =
        "We'll email you a confirmation link. You can browse right away, but saving trips needs a confirmed address.";
      authPasswordLabel.textContent = "Create Password (min 10 characters)";
      authPasswordInput.placeholder = "Choose a strong password";
      authPasswordInput.autocomplete = "new-password";
      submitAuthBtn.textContent = "Register";
    } else if (next === "forgot") {
      authModalHeading.textContent = "Reset Your Password";
      authModalSubtext.textContent =
        "Enter the email address on your account and we'll send you a link to choose a new password.";
      submitAuthBtn.textContent = "Send Reset Link";
    }
  }

  async function checkSessionStatus() {
    try {
      const res = await fetch("auth.php?action=status", { credentials: "same-origin" });
      const data = await res.json();
      applyStatus(data);
      if (state.user) {
        try {
          await refreshBillingStatus();
        } catch (billingError) {
          console.warn("Billing status check failed:", billingError);
        }
      }

      const billingReturn = new URLSearchParams(window.location.search).get("billing");
      if (billingReturn === "success" || billingReturn === "cancelled") {
        openModal(billingModal);
        if (billingReturn === "success") {
          try {
            const billing = state.user ? await refreshBillingStatus() : null;
            showBillingMessage(
              billing && billing.is_pro
                ? "Payment confirmed. Pro is active on your account."
                : "Stripe returned you to the site. We’re waiting for payment confirmation; refresh this panel in a moment."
            );
          } catch {
            showBillingMessage("Payment return received, but plan status could not be checked. Refresh this panel shortly.");
          }
        } else {
          showBillingMessage("Checkout was canceled. No payment was made.");
        }
        const url = new URL(window.location.href);
        url.searchParams.delete("billing");
        window.history.replaceState({}, "", url);
      }
    } catch (err) {
      console.warn("Auth status check failed:", err);
    }
  }

  /* ------------------------------------------------------------- events -- */
  tabLoginBtn.addEventListener("click", () => setMode("login"));
  tabRegisterBtn.addEventListener("click", () => setMode("register"));

  forgotPasswordLink.addEventListener("click", (event) => {
    event.preventDefault();
    authEmailInput.value = state.user ? state.user.email : authEmailInput.value;
    setMode("forgot");
  });

  openAuthModalBtn.addEventListener("click", () => {
    setMode("login");
    openModal(authModal);
  });

  loginForOriginalBtn.addEventListener("click", () => {
    downloadKmzMenu.open = false;
    setMode("login");
    openModal(authModal);
  });

  closeAuthModalBtn.addEventListener("click", () => closeModal(authModal));
  openBillingBtn.addEventListener("click", async () => {
    billingMessage.style.display = "none";
    openModal(billingModal);
    try {
      await refreshBillingStatus();
    } catch (err) {
      billingStatusText.textContent = err.message;
    }
  });
  closeBillingBtn.addEventListener("click", () => closeModal(billingModal));

  async function startCheckout(offering, button) {
    if (!state.user) {
      closeModal(billingModal);
      setMode("login");
      openModal(authModal);
      return;
    }
    if (!state.user.verified) {
      showBillingMessage("Confirm your email address before starting checkout.", "error");
      return;
    }

    button.disabled = true;
    const original = button.textContent;
    button.textContent = "Opening secure checkout…";
    try {
      const data = await billingPost("checkout", { offering });
      if (!data.url || !data.url.startsWith("https://checkout.stripe.com/")) {
        throw new Error("Stripe returned an unexpected checkout URL.");
      }
      window.location.assign(data.url);
    } catch (err) {
      showBillingMessage(err.message, "error");
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  subscribeProBtn.addEventListener("click", () => startCheckout("subscription", subscribeProBtn));
  buyLifetimeProBtn.addEventListener("click", () => startCheckout("lifetime", buyLifetimeProBtn));
  manageBillingBtn.addEventListener("click", async () => {
    manageBillingBtn.disabled = true;
    try {
      const data = await billingPost("portal");
      if (!data.url || !data.url.startsWith("https://billing.stripe.com/")) {
        throw new Error("Stripe returned an unexpected billing portal URL.");
      }
      window.location.assign(data.url);
    } catch (err) {
      showBillingMessage(err.message, "error");
    } finally {
      manageBillingBtn.disabled = false;
    }
  });

  [authEmailInput, authPasswordInput].forEach((input) => {
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        submitAuthBtn.click();
      }
    });
  });

  submitAuthBtn.addEventListener("click", async () => {
    clearFeedback();

    const email = authEmailInput.value.trim();
    const password = authPasswordInput.value;
    submitAuthBtn.disabled = true;
    const originalLabel = submitAuthBtn.textContent;
    submitAuthBtn.textContent = "Working...";

    try {
      if (mode === "login") {
        const data = await api("login", { email, password });
        applyStatus(data);
        try {
          await refreshBillingStatus();
        } catch (billingError) {
          console.warn("Could not load plan status after login:", billingError);
        }
        authPasswordInput.value = "";
        closeModal(authModal);
      } else if (mode === "register") {
        const data = await api("register", { email, password });
        if (data.logged_in) {
          applyStatus(data);
          try {
            await refreshBillingStatus();
          } catch (billingError) {
            console.warn("Could not load plan status after registration:", billingError);
          }
        }
        authPasswordInput.value = "";
        showNotice(data.message || "Check your inbox to confirm your address.");
      } else if (mode === "forgot") {
        const data = await api("forgot", { email });
        showNotice(data.message || "If that address has an account, we sent a reset link.");
      }
    } catch (err) {
      showError(err.message);
      if (err.code === "EMAIL_UNVERIFIED" && state.user) {
        state.user.verified = false;
        updateUI();
      }
    } finally {
      submitAuthBtn.disabled = false;
      submitAuthBtn.textContent = originalLabel;
    }
  });

  logoutBtn.addEventListener("click", async () => {
    try {
      await api("logout");
    } catch (err) {
      console.warn("Logout failed:", err);
    }
    state.user = null;
    state.csrf = null;
    state.billing = null;
    updateUI();
    renderBilling();
    await checkSessionStatus();
  });

  resendVerifyBtn.addEventListener("click", async () => {
    resendVerifyBtn.disabled = true;
    const originalLabel = resendVerifyBtn.textContent;
    resendVerifyBtn.textContent = "Sending...";
    try {
      await api("resend_verification");
      resendVerifyBtn.textContent = "Sent!";
      setTimeout(() => (resendVerifyBtn.textContent = originalLabel), 2500);
    } catch (err) {
      resendVerifyBtn.textContent = originalLabel;
      alert(err.message);
    } finally {
      resendVerifyBtn.disabled = false;
    }
  });

  /* --------------------------------------------------------------- save -- */
  openSaveModalBtn.addEventListener("click", () => {
    if (!state.user) {
      setMode("login");
      openModal(authModal);
      return;
    }
    shareResultBox.style.display = "none";
    lockedDirDisplay.textContent = `/trip/${state.user.folderSlug}/`;
    openModal(saveModal);
  });

  closeSaveModalBtn.addEventListener("click", () => closeModal(saveModal));

  saveImageQualitySelect.addEventListener("change", updateSaveQualityAccess);

  copySavedUrlBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(generatedShareUrl.value);
    copySavedUrlBtn.textContent = "Copied!";
    setTimeout(() => (copySavedUrlBtn.textContent = "Copy Link"), 2000);
  });

  async function sha256Hex(blob) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("Secure image verification is unavailable in this browser. Use HTTPS and try again.");
    }
    const digest = await window.crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function uploadOriginalAsset(tripSlug, index, asset) {
    const sha256 = await sha256Hex(asset.blob);
    // The upload endpoint is idempotent for a matching content hash, so one
    // POST per image is enough; avoid two extra preflight requests per photo.
    const filename = `original_${index + 1}_${sha256}.${asset.extension}`;

    const formData = new FormData();
    formData.append("action", "upload");
    formData.append("trip_slug", tripSlug);
    formData.append("filename", filename);
    formData.append("sha256", sha256);
    formData.append("original_file", asset.blob, filename);

    const headers = state.csrf ? { "X-CSRF-Token": state.csrf } : {};
    const response = await fetch("save_original.php", {
      method: "POST",
      body: formData,
      headers,
      credentials: "same-origin",
    });
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      if (response.status === 403) {
        const responseDetails = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
        const server = response.headers.get("server");
        const requestId = response.headers.get("cf-ray")
          || response.headers.get("x-request-id")
          || response.headers.get("x-mod-security-id");
        throw new Error(
          "The upload request received a non-JSON HTTP 403."
          + (server ? ` Server: ${server}.` : "")
          + (requestId ? ` Request ID: ${requestId}.` : "")
          + (responseDetails ? ` Response: ${responseDetails}` : "")
          + " Ask HostGator/Cloudflare to trace this request ID and check WAF/security events for POST /save_original.php."
        );
      }
      const responseDetails = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
      throw new Error(
        `Original image upload returned HTTP ${response.status} (non-JSON).`
        + (responseDetails ? ` Server response: ${responseDetails}` : "")
      );
    }

    if (!response.ok || !data.success) {
      let message = data.error || "Original image upload failed.";
      if (data.php_upload_error !== undefined) {
        message += ` (PHP upload error ${data.php_upload_error}; upload_max_filesize=${data.upload_max_filesize}; post_max_size=${data.post_max_size})`;
      } else if (data.error_code) {
        message += ` (${data.error_code})`;
      }
      const error = new Error(message);
      error.code = data.error_code || "";
      throw error;
    }
    return data.filename || filename;
  }

  async function completeOriginalImageSave(tripSlug, originalFiles) {
    const formData = new FormData();
    formData.append("action", "complete");
    formData.append("trip_slug", tripSlug);
    formData.append("original_files", JSON.stringify(originalFiles));

    const headers = state.csrf ? { "X-CSRF-Token": state.csrf } : {};
    const response = await fetch("save_original.php", {
      method: "POST",
      body: formData,
      headers,
      credentials: "same-origin",
    });
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Original image save returned HTTP ${response.status} (non-JSON).`);
    }

    if (!response.ok || !data.success) {
      const error = new Error(data.error || "Could not finish saving original images.");
      error.code = data.error_code || "";
      throw error;
    }
    return data;
  }

  async function saveToDirectory(saveMode) {
    if (!state.user) {
      closeModal(saveModal);
      setMode("login");
      openModal(authModal);
      return;
    }

    const requestedTripSlug = tripNameInput.value.trim().toLowerCase()
      .replace(/[^a-z0-9_-]/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
    const tripSlug = requestedTripSlug || `trip-${Date.now()}`;
    const imageQuality = saveImageQualitySelect.value;
    const active = getActivePhotos();
    if (!active.length) return;
    if (imageQuality === "original" && (!state.billing || !state.billing.is_pro)) {
      openModal(billingModal);
      showBillingMessage("Original photo hosting requires an active Pro or Lifetime Pro entitlement.", "error");
      return;
    }

    saveKmzOnlyBtn.disabled = true;
    saveImagesOnlyBtn.disabled = true;
    const activeBtn = saveMode === "kmz_only" ? saveKmzOnlyBtn : saveImagesOnlyBtn;
    const origLabel = activeBtn.textContent;
    activeBtn.textContent = "Uploading...";

    try {
      let data;
      if (imageQuality === "original" && saveMode === "images_only") {
        const uploadedOriginals = [];
        for (let idx = 0; idx < active.length; idx++) {
          let asset;
          try {
            asset = await prepareOriginalImageAsset(active[idx]);
          } catch (error) {
            throw new Error(`Could not prepare original image ${idx + 1} (${active[idx].name}): ${error.message}`);
          }
          if (!asset) continue;
          activeBtn.textContent = `Uploading original ${uploadedOriginals.length + 1} of ${active.length}...`;
          let filename;
          try {
            filename = await uploadOriginalAsset(tripSlug, idx, asset);
          } catch (error) {
            throw new Error(`Original image ${idx + 1} (${active[idx].name}): ${error.message}`);
          }
          uploadedOriginals.push({ index: idx + 1, filename });
        }
        if (!uploadedOriginals.length) {
          throw new Error("No original image files are available to save.");
        }
        data = await completeOriginalImageSave(tripSlug, uploadedOriginals);
      } else {
        const formData = new FormData();
        formData.append("trip_slug", tripSlug);
        formData.append("save_mode", saveMode);
        formData.append("image_quality", imageQuality);

        if (saveMode === "kmz_only") {
        const originalUrls = [];
        const uploadedOriginals = [];
        if (imageQuality === "original") {
          for (let idx = 0; idx < active.length; idx++) {
            let asset;
            try {
              asset = await prepareOriginalImageAsset(active[idx]);
            } catch (error) {
              throw new Error(`Could not prepare original image ${idx + 1} (${active[idx].name}): ${error.message}`);
            }
            if (!asset) continue;

            activeBtn.textContent = `Uploading original ${uploadedOriginals.length + 1} of ${active.length}...`;
            let filename;
            try {
              filename = await uploadOriginalAsset(tripSlug, idx, asset);
            } catch (error) {
              throw new Error(`Original image ${idx + 1} (${active[idx].name}): ${error.message}`);
            }
            const originalUrl = new URL("original_image.php", window.location.href);
            originalUrl.searchParams.set("folder", state.user.folderSlug);
            originalUrl.searchParams.set("trip", tripSlug);
            originalUrl.searchParams.set("filename", filename);
            originalUrls[idx] = originalUrl.href;
            uploadedOriginals.push({ index: idx + 1, filename });
          }
          if (!uploadedOriginals.length) {
            throw new Error("No original image files are available to host for this trip.");
          }
          formData.append("original_files", JSON.stringify(uploadedOriginals));
        }

        // Keep the KMZ small. Original files are stored separately and loaded
        // from the server only when a viewer opens a photo.
        const kmzBlob = await buildKmzBlob(
          active,
          tripSlug,
          isConnectPathChecked(),
          "compact",
          { originalUrls }
        );
        formData.append("kmz_file", kmzBlob, `${tripSlug}.kmz`);
        } else {
          let attached = 0;
          for (let idx = 0; idx < active.length; idx++) {
            const photo = active[idx];
            let blob = photo.resizedBlob || photo.originalBlob;
            if (!blob) continue;
            if (photo.originalBlob && blob === photo.originalBlob) {
              blob = await resizeImageToBlob(blob, 1000, 0.82);
            }

            const originalName = (photo.originalName || photo.name || `photo_${idx + 1}.jpg`)
              .split(/[\\/]/).pop();
            const stem = originalName.replace(/\.[^.]+$/, "")
              .replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || `photo_${idx + 1}`;
            formData.append("photos[]", blob, `${stem}.jpg`);
            attached++;
          }
          if (attached === 0) throw new Error("No image blobs available to upload.");
        }

        const headers = state.csrf ? { "X-CSRF-Token": state.csrf } : {};
        const res = await fetch("save_trip.php", {
          method: "POST",
          body: formData,
          headers,
          credentials: "same-origin",
        });
        const rawText = await res.text();
        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(`Server returned HTTP ${res.status} (non-JSON).`);
        }

        if (!res.ok || !data.success) {
          const err = new Error(data.error || "Upload failed");
          err.code = data.error_code || "";
          throw err;
        }
      }
      if (state.billing) {
        state.billing.storage_used_bytes = data.storage_used_bytes;
        state.billing.storage_quota_bytes = data.storage_quota_bytes;
        state.billing.storage_used_label = formatBytes(data.storage_used_bytes);
        renderBilling();
      }

      shareResultBox.style.display = "flex";
      const statusHeader = shareResultBox.querySelector("strong");

      if (saveMode === "kmz_only" && data.kmz_path) {
        const fullShareUrl = `${window.location.origin}/?kmz=${encodeURIComponent(data.kmz_path)}`;
        statusHeader.textContent = "Saved .KMZ! Share this 3D Map Link:";
        generatedShareUrl.value = fullShareUrl;
        downloadHostedKmzLink.href = data.kmz_path;
        downloadHostedKmzLink.style.display = "inline";
        window.history.replaceState({}, "", `/?kmz=${encodeURIComponent(data.kmz_path)}`);
      } else {
        statusHeader.textContent = `Saved ${data.saved_photos.length} image(s) to /trip/${data.folder_slug}/${tripSlug}/`;
        generatedShareUrl.value = `${window.location.origin}/trip/${data.folder_slug}/${tripSlug}/`;
        downloadHostedKmzLink.style.display = "none";
      }
    } catch (err) {
      if (err.code === "QUOTA_EXCEEDED" || err.code === "FILE_TOO_LARGE" || err.code === "PRO_REQUIRED") {
        openModal(billingModal);
        try {
          await refreshBillingStatus();
        } catch {
          // Keep the upload error visible even if billing status is unavailable.
        }
        showBillingMessage(err.message, "error");
      }
      if (err.code === "EMAIL_UNVERIFIED" && state.user) {
        state.user.verified = false;
        updateUI();
      }
      if (err.code !== "QUOTA_EXCEEDED" && err.code !== "FILE_TOO_LARGE" && err.code !== "PRO_REQUIRED") {
        alert(`Save failed: ${err.message}`);
      }
    } finally {
      saveKmzOnlyBtn.disabled = false;
      saveImagesOnlyBtn.disabled = false;
      activeBtn.textContent = origLabel;
    }
  }

  function formatBytes(bytes) {
    let value = Number(bytes) || 0;
    const units = ["B", "KB", "MB", "GB", "TB"];
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
      value /= 1024;
      index++;
    }
    return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
  }

  saveKmzOnlyBtn.addEventListener("click", () => saveToDirectory("kmz_only"));
  saveImagesOnlyBtn.addEventListener("click", () => saveToDirectory("images_only"));

  /* ---------------------------------------------------------- my trips -- */
  closeMyTripsBtn.addEventListener("click", () => closeModal(myTripsModal));

  async function fetchAndRenderMyTrips() {
    if (!state.user) return;

    const folderSlug = state.user.folderSlug;
    myTripsDirLabel.textContent = `/trip/${folderSlug}/`;
    myTripsList.innerHTML = `<p style="font-size: 0.85rem; color: #5f6368;">Loading saved trips...</p>`;

    try {
      const res = await fetch("my_trips.php?action=list", { credentials: "same-origin" });
      const rawText = await res.text();
      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(`Server returned HTTP ${res.status} (non-JSON).`);
      }

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not load trips");
      }

      if (!data.trips.length) {
        myTripsList.innerHTML = `<p style="font-size: 0.85rem; color: #5f6368; padding: 12px 0;">No trips saved yet in <code>/trip/${escapeHtml(folderSlug)}/</code>. Upload photos and click <b>Save to Site</b> to store your first trip.</p>`;
        return;
      }

      myTripsList.innerHTML = "";
      data.trips.forEach((trip) => {
        const row = document.createElement("div");
        row.style.cssText =
          "display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 12px; border:1px solid #dadce0; border-radius:8px; background:#fafafa;";

        const infoDiv = document.createElement("div");
        infoDiv.style.cssText = "min-width:0; flex:1;";
        infoDiv.innerHTML = `
          <div style="font-weight:600; font-size:0.9rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            ${escapeHtml(trip.slug)}
          </div>
          <div style="font-size:0.76rem; color:#5f6368; margin-top:2px;">
            ${trip.kmz_path ? `${trip.size_kb} KB .KMZ` : "Images only"}
            ${trip.image_count > 0 ? ` • ${trip.image_count} image(s)` : ""}
            • ${escapeHtml(trip.updated_at)}
          </div>
        `;

        const btnGroup = document.createElement("div");
        btnGroup.style.cssText = "display:flex; gap:6px; align-items:center;";

        if (trip.kmz_path) {
          const loadBtn = document.createElement("button");
          loadBtn.type = "button";
          loadBtn.textContent = "Load on Map";
          loadBtn.style.cssText = "padding:6px 10px; font-size:0.8rem;";
          loadBtn.addEventListener("click", () => {
            closeModal(myTripsModal);
            onLoadSavedKmz(trip.kmz_path);
          });
          btnGroup.appendChild(loadBtn);
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "secondary";
        delBtn.textContent = "Delete";
        delBtn.style.cssText = "padding:6px 10px; font-size:0.8rem; color:#d93025; border-color:#f5c2c7;";
        delBtn.addEventListener("click", async () => {
          if (!confirm(`Delete "${trip.slug}" permanently from /trip/${folderSlug}/?`)) return;
          delBtn.disabled = true;
          delBtn.textContent = "Deleting...";
          try {
            const formData = new FormData();
            formData.append("action", "delete");
            formData.append("slug", trip.slug);
            const headers = state.csrf ? { "X-CSRF-Token": state.csrf } : {};
            const delRes = await fetch("my_trips.php", {
              method: "POST",
              body: formData,
              headers,
              credentials: "same-origin",
            });
            const delData = await delRes.json();
            if (!delRes.ok || !delData.success) {
              throw new Error(delData.error || "Delete failed");
            }
            row.remove();
            if (!myTripsList.children.length) {
              fetchAndRenderMyTrips();
            }
          } catch (err) {
            alert(`Error: ${err.message}`);
            delBtn.disabled = false;
            delBtn.textContent = "Delete";
          }
        });
        btnGroup.appendChild(delBtn);

        row.appendChild(infoDiv);
        row.appendChild(btnGroup);
        myTripsList.appendChild(row);
      });
    } catch (err) {
      myTripsList.innerHTML = `<p style="color:#d93025; font-size:0.84rem;">${escapeHtml(err.message)}</p>`;
    }
  }

  openMyTripsBtn.addEventListener("click", () => {
    if (!state.user) return;
    openModal(myTripsModal);
    fetchAndRenderMyTrips();
  });

  return { checkSessionStatus };
}
