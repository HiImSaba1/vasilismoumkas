import {readFile} from "node:fs/promises";
import path from "node:path";
import {PDFDocument,PDFFont,rgb} from "pdf-lib";

export async function pdfBrand(pdf:PDFDocument){
  const embed=async(name:string)=>pdf.embedFont(await readFile(path.join(process.cwd(),"public","fonts",name)),{subset:false});
  const [heading,body,fallback]=await Promise.all([embed("KarenaSerif-Extralight.otf"),embed("BricolageGrotesque.otf"),embed("Roboto-Variable.ttf")]);
  return {heading,body,fallback,ink:rgb(60/255,49/255,41/255),paper:rgb(1,251/255,242/255),muted:rgb(158/255,150/255,142/255)};
}
export function pdfFontFor(preferred:PDFFont,fallback:PDFFont,text:string){
  const supported=new Set(preferred.getCharacterSet());
  return [...text].every(char=>char==="\n"||char==="\r"||supported.has(char.codePointAt(0)!))?preferred:fallback;
}
export function pdfUpper(text:string){
  return text.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").normalize("NFC");
}
