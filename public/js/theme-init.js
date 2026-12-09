try {
  document.documentElement.dataset.theme = localStorage.getItem('au-path-pilot-theme') === 'dark' ? 'dark' : 'light';
} catch (error) {
  document.documentElement.dataset.theme = 'light';
  console.error('Unable to load the theme preference:', error);
}
