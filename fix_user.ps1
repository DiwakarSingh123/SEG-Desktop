$file = 'C:\Users\SIU-11\Desktop\SEG_OneDesk\src\components\OneDeskApp.tsx'
$c = [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8)

$depts = "['Admin','Housekeeping','Networking','Civil','Registrar','Approval \u2013 Council','Court Approval','Internet']"

# Fix 1: new user dept input -> select
$old1 = @'
              <label className="field">
                Department
                <input name="dept" required />
              </label>
'@
$new1 = @"
              <label className=""field"">
                Department
                <select name=""dept"" required defaultValue="""">
                  <option value="""">Select department</option>
                  {$depts.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </label>
"@
if ($c.Contains($old1)) { $c = $c.Replace($old1, $new1); Write-Output 'Fix1 new-user-dept OK' } else { Write-Output 'Fix1 NOT FOUND' }

# Fix 2: edit user form - add name and dept fields before Role
$old2 = @'
            <div className="formgrid">
              <label className="field">
                Role
                <select name="role" defaultValue={x.role}>
'@
$new2 = @"
            <div className=""formgrid"">
              <label className=""field"">
                Full name
                <input name=""name"" defaultValue={x.name} required />
              </label>
              <label className=""field"">
                Department
                <select name=""dept"" required defaultValue={x.dept}>
                  {$depts.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </label>
              <label className=""field"">
                Role
                <select name=""role"" defaultValue={x.role}>
"@
if ($c.Contains($old2)) { $c = $c.Replace($old2, $new2); Write-Output 'Fix2 edit-user-fields OK' } else { Write-Output 'Fix2 NOT FOUND' }

# Fix 3: pass name and dept in edit user API call
$old3 = "                api(`staff/${modal.id}`, {`n                  role: d.role,`n                  active: d.active === '1',"
$new3 = "                api(`staff/${modal.id}`, {`n                  name: d.name,`n                  dept: d.dept,`n                  role: d.role,`n                  active: d.active === '1',"
if ($c.Contains($old3)) { $c = $c.Replace($old3, $new3); Write-Output 'Fix3 api-call OK' } else { Write-Output 'Fix3 NOT FOUND' }

[IO.File]::WriteAllText($file, $c, [Text.Encoding]::UTF8)
Write-Output 'Done'
