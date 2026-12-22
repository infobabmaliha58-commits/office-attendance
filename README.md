# Netlify par publish karne ke steps (computer se)

1. Zip ko computer par Extract karein.
2. github.com par free account > New repository > naam: office-attendance > Private > Create.
3. "uploading an existing file" par click karein. Extract kiye folder ke ANDAR ki sab cheezein
   (netlify, public folder aur baaki files) drag karein > Commit changes.
4. app.netlify.com par login (GitHub se) > Add new project > Import an existing project > GitHub > repository chunein > Deploy.
5. Project configuration > Environment variables > Add: ADMIN_PASSWORD = apna mazboot password (8+).
6. Deploys > Trigger deploy > Deploy project.
7. Site kholein. Login: Code ADMIN, password jo step 5 mein diya.

Netlify Drop (drag and drop) use na karein; login/database wala hissa (function) shayad na chale.

## Setup
1. Office Location: office ke andar se current location lein, radius 50, Save.
2. Employees: 19 naam aur password set karein. Password set hone se pehle employee login nahi kar sakta.
3. QR Cards: print karein. Site ka naam/address card print karne se PEHLE final kar lein,
   address badla to cards dobara print karne honge.

## Dhyan
- Free plan mein har mahine 300 credits milte hain; har production deploy 15 credits leta hai.
  Netlify ke usage page par nazar rakhein.
- Excel report ko har mahine download karke apne paas rakhein.
- Ek report mein zyada se zyada 62 din.
