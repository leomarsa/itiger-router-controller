{
  const button = document.getElementById('copy'), code = document.getElementById('cmd');
  const label = button.textContent;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = button.dataset.done;
    } catch {
      getSelection().selectAllChildren(code);
      button.textContent = button.dataset.manual;
    }
    setTimeout(() => { button.textContent = label; }, 2000);
  });
}
