document.addEventListener('json-formatter:loaded', (event) => {
  try {
    window.json = JSON.parse(event.detail)
    console.info('MyTools: type json in this console to inspect the JSON on this page.')
  } catch (error) {
    console.warn('MyTools could not hand this JSON to the console.', error)
  }
})
