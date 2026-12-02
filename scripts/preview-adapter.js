// The offline page uses only in-memory synthetic records.
const demoActor = "demo-gast";
const demoSession = { user: { id: demoActor }, access_token: "demo" };
const demoRecords = new Map();
const demoPhotos = new Map();
let demoId = 0;

let denyNextLocation = false;
function locate(success, failure) {
  if (denyNextLocation) {
    denyNextLocation = false;
    failure({ code: 1 });
    return;
  }
  success({ coords:{ latitude:49.45, longitude:11.08 } });
}

function connect() {
  $("previewHint").hidden = false;
  $("demoDenyGps").onclick = () => {
    denyNextLocation = true;
    $("gps").click();
  };
  $("photo").hidden = true;
  $("demoPhoto").hidden = false;
  $("demoPhoto").onclick = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#cce0c5";
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = "#809b75";
    ctx.fillRect(0, 210, 640, 150);
    ctx.fillStyle = "#253d34";
    ctx.beginPath();
    ctx.ellipse(300, 246, 57, 64, -.15, 0, 2 * Math.PI);
    ctx.ellipse(351, 261, 35, 41, .3, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillRect(290, 168, 19, 22);
    ctx.fillStyle = "#fff";
    ctx.font = "20px system-ui";
    ctx.fillText("Synthetisches Beispielfoto", 20, 336);
    canvas.toBlob(blob => {
      if (!blob) return;
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], "beispielfoto.jpg", { type:"image/jpeg" }));
      $("photo").files = transfer.files;
      $("photo").onchange();
    }, "image/jpeg");
  };
  return {
    auth: { getSession: async () => ({ data:{ session:demoSession } }) },
    functions: { invoke: async () => ({ data:{ address:"Beispielweg, 90402 Nürnberg" } }) },
    storage: { from: () => ({
      createSignedUrl: async path => ({ data:{ signedUrl:demoPhotos.get(Number(path.split("/")[1])) } }),
    }) },
    from(table) {
      return {
        insert(fields) {
          const id = ++demoId;
          const saved = { ...fields, id, report_number:"DEMO-" + id, status:"submitted" };
          demoRecords.set(id, saved);
          return { select: () => ({ single: async () => ({ data:saved }) }) };
        },
        select: () => ({ eq: (_column, id) => table === "reports"
          ? { order: () => ({ range: async (from, to) => ({
            data:[...demoRecords.values()].reverse().slice(from, to + 1),
          }) }) }
          : Promise.resolve({ data:demoPhotos.has(id) ? [{
            image_url:demoActor + "/" + id + "/photo.jpg", storage_bucket:"report-images-clean-p1",
          }] : [] }),
        }),
      };
    },
  };
}

function reportMedia(_client, _config, action, id, body) {
  if (action === "upload") demoPhotos.set(id, URL.createObjectURL(body));
  if (action === "delete") {
    const url = demoPhotos.get(id);
    if (url) URL.revokeObjectURL(url);
    demoPhotos.delete(id);
    demoRecords.delete(id);
  }
}
