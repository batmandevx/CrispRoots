async function fetchTemplate() {
  const templateId = "cmek7a7o40001jo04o2punn5l";
  const apiKey = "8Zy1WgHe2K9bNX7VuP3dMco4LRqv5T0lCAJQi6ErsYfFtnxSDhwUmOGIBjzka38y";
  const url = `https://flowbit-idp-p3xv.vercel.app/api/document-templates/public/${templateId}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: { 'x-api-key': apiKey }
  });

  const result = await response.json();
  console.log(JSON.stringify(result, null, 2));
}

fetchTemplate().catch(console.error);
