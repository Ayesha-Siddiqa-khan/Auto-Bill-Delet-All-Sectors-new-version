// background.js – Triggers bill cancellation when extension icon is clicked
chrome.action.onClicked.addListener(async (tab) => {
  console.log("[Background] Extension icon clicked");
  console.log("[Background] Current tab:", tab.url);
  
  if (!tab?.id) {
    console.error("[Background] No tab ID found");
    return;
  }
  
  try {
    // Inject the content script
    console.log("[Background] Attempting to inject script...");
    
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
    
    console.log("[Background] Script injected successfully");
    
  } catch (err) {
    console.error("[Background] Injection failed:", err);
    console.error("[Background] Error details:", err.message);
    
    // Try to show error to user
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          alert("⚠️ Extension Error: Could not inject script. Check console for details.");
        }
      });
    } catch (e) {
      console.error("[Background] Could not show error alert:", e);
    }
  }
});