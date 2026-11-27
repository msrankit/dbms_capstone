// Applies the saved colour theme before the page paints.
try {
  const saved = localStorage.getItem('tvms-theme');
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
} catch { /* storage unavailable: follow the system setting */ }
