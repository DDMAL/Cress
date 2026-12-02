importScripts('../assets/js/xmllint.js');

// One long-lived worker validates every request. The schema is sent once
// ({type: 'init', schema}); each request is {id, xml} and gets back
// {id, errors} or {id, failed}.
let schema = null;

onmessage = (event) => {
  const message = event.data;
  if (message.type === 'init') {
    schema = message.schema;
    return;
  }
  if (schema === null) {
    postMessage({ id: message.id, failed: 'Validation schema not loaded' });
    return;
  }
  try {
    const results = xmllint.validateXML({
      xml: message.xml,
      schema,
      format: 'rng',
      // Room for a batch of snippets in one document.
      TOTAL_MEMORY: 67108864,
    });
    postMessage({ id: message.id, errors: results.errors || [] });
  } catch (e) {
    postMessage({ id: message.id, failed: String((e && e.message) || e) });
  }
};
