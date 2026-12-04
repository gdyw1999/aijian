from PIL import Image
img = Image.open(r"C:\Users\QL0423\AppData\Local\Temp\aijian-icon.png").convert("RGBA")
img.save(r"E:\ai剪辑\desktop\build\icon.ico", format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
print("ok", img.size)