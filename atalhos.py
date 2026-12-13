"""Gera e assina os dois atalhos do iPhone. Uso: python3 atalhos.py PASTA_DE_SAIDA"""
import plistlib, subprocess, sys, uuid, pathlib
sai = pathlib.Path(sys.argv[1]); sai.mkdir(parents=True, exist_ok=True)
U = lambda: str(uuid.uuid4()).upper()
acao = lambda i, **p: {"WFWorkflowActionIdentifier": "is.workflow.actions." + i, "WFWorkflowActionParameters": p}
var = lambda u, n: {"OutputUUID": u, "Type": "ActionOutput", "OutputName": n}
anexo = lambda u, n: {"Value": var(u, n), "WFSerializationType": "WFTextTokenAttachment"}
def texto(*partes):  # strings e (uuid, nome)
    s, at = "", {}
    for p in partes:
        if isinstance(p, str): s += p
        else: at["{%d, 1}" % len(s)] = var(*p); s += "￼"
    return {"Value": {"string": s, "attachmentsByRange": at}, "WFSerializationType": "WFTextTokenString"}

def atalho(nome, acoes, cor, icone):
    d = {"WFWorkflowClientVersion": "2607.0.2", "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900",
         "WFWorkflowIcon": {"WFWorkflowIconStartColor": cor, "WFWorkflowIconGlyphNumber": icone},
         "WFWorkflowTypes": [], "WFWorkflowInputContentItemClasses": [], "WFWorkflowImportQuestions": [], "WFWorkflowHasShortcutInputVariables": False, "WFWorkflowActions": acoes}
    cru = sai / (nome + "-cru.shortcut"); cru.write_bytes(plistlib.dumps(d, fmt=plistlib.FMT_BINARY))
    subprocess.run(["shortcuts", "sign", "--mode", "anyone", "--input", str(cru), "--output", str(sai / (nome + ".shortcut"))], check=True, stderr=subprocess.DEVNULL)
    cru.unlink(); print("ok", nome)

p, h, f = U(), U(), U()
atalho("Lançar gasto", [
    acao("ask", UUID=p, WFAskActionPrompt="O que aconteceu?", WFInputType="Text"),
    acao("date", UUID=h, WFDateActionMode="Current Date"),
    acao("format.date", UUID=f, WFDate=texto((h, "Date")), WFDateFormatStyle="Custom", WFDateFormat="yyyy-MM-dd HH.mm.ss"),
    acao("documentpicker.save", WFInput=anexo(p, "Provided Input"), WFAskWhereToSave=False, WFSaveFileOverwrite=False, WFFileDestinationPath=texto("/Financeiro/entrada/", (f, "Formatted Date"), ".txt")),
    acao("showresult", Text=texto("Anotado: ", (p, "Provided Input"))),
], 463140863, 59743)
g = U()
atalho("Meu dinheiro", [
    acao("documentpicker.open", UUID=g, WFShowFilePicker=False, SelectMultiple=False, WFFileErrorIfNotFound=True, WFGetFilePath="/Financeiro/resumo.txt"),
    acao("showresult", Text=texto((g, "File"))),
], 463140863, 59780)
