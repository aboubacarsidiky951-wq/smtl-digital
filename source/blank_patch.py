BLANK_FN='''function blankData(){["vehicles","drivers","deps","tickets","parcels","parts","movs","orders","ivs","staff","ledger","controls","shifts","claims","notifs","audit","reports","fuel","fuelOrders","trips","gps","mail","rdv","leaves","sanctions","safetyAlerts","sources","remLog","routes","stations","bureaus"].forEach(function(k){S[k]=[]});["contracts","remind","press"].forEach(function(k){S[k]={}});S.tank.level=0;S.locInit=true;S.deptInit=true;S.fuelInit=true;S.__blank=true;U.sub.direction="demarrage"}
'''
def apply(s):
    a='function acct(){'
    assert s.count(a)==1
    s=s.replace(a,BLANK_FN+a)
    b='acctInit();locInit();deptInit();runReminders()'
    assert s.count(b)==1
    s=s.replace(b,'if(window.__BLANK&&!S.__blank)blankData();\n  '+b)
    return s
