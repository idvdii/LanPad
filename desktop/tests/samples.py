from pathlib import Path
from io import BytesIO
import csv, json
from docx import Document
from docx.shared import Inches
from pptx import Presentation
from pptx.util import Inches as PI
from pptx.dml.color import RGBColor
from openpyxl import Workbook
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.pagesizes import A4
from PIL import Image, ImageDraw

out=Path(__file__).resolve().parent/'samples'
out.mkdir(exist_ok=True)
# Synthetic resolution chart and colored squares for display tests.
im=Image.new('RGB',(4200,2600),'#edfbf8')
d=ImageDraw.Draw(im)
for i,col in enumerate(('#0d655a','#36b398','#92dda6','#efb84c','#23519a','#f57f5d')):
 d.rectangle((i*700,0,(i+1)*700,1200),fill=col)
for i in range(42):
 d.line((i*100,1200,i*100,2600),fill='#6b8e9a',width=i%8+1)
for i in range(14):d.line((0,1200+i*100,4200,1200+i*100),fill='#abc1b5',width=i%7+1)
d.ellipse((1490,760,2710,1980),fill='#fff',outline='#07382d',width=40)
d.rectangle((1830,1080,2370,1620),fill='#146959')
im.save(out/'宽幅图片.png')
im=Image.new('RGB',(400,220),'#124f46')
d=ImageDraw.Draw(im)
for i,h in enumerate((39,82,64,110,164)):d.rounded_rectangle((42+i*66,195-h,82+i*66,195),5,fill='#bef692')
im.save(out/'文档示意.png')
doc=Document()
doc.add_heading('年度规划 · Word',0)
doc.add_paragraph('本地预览，保留中文和英文。Hello LanPad.')
doc.add_heading('本周重点',1)
doc.add_paragraph('先完成测试。').add_run('两个平台协作。').bold=True
table=doc.add_table(rows=3,cols=2)
table.style='Table Grid'
for i,row in enumerate([('项目','进度'),('表格','完成'),('插图','联调')]):
 for j,s in enumerate(row):table.cell(i,j).text=s
doc.add_picture(str(out/'文档示意.png'),width=Inches(3.7))
doc.save(out/'工作周报.docx')
p=Presentation()
for i in range(3):
 slide=p.slides.add_slide(p.slide_layouts[6])
 box=slide.shapes.add_textbox(PI(.6),PI(.5),PI(8.8),PI(1))
 box.text_frame.text='项目进展 · 第 '+str(i+1)+' 页'
 para=box.text_frame.paragraphs[0]
 from pptx.util import Pt
 para.font.size=Pt(34)
 for r in para.runs:r.font.size=Pt(34);r.font.bold=True;r.font.color.rgb=RGBColor(14,98,82)
 slide.shapes.add_picture(str(out/'文档示意.png'),PI(.65),PI(1.8),PI(5.2))
 slide.shapes.add_textbox(PI(6.15),PI(2.2),PI(3.4),PI(4)).text_frame.text='里程碑 '+str(i+1)+'\n\n预览图文\n跨端同步\n本地保存'
p.save(out/'演示文稿.pptx')
w=Workbook()
tab=w.active;tab.title='项目分工';tab.append(['项目','工时','负责人']);tab.append(['安卓端',8,'甲']);tab.append(['电脑端',12,'乙'])
tab=w.create_sheet('第二季度');tab.append(['季度','计划']);tab.append(['Q2','同步验证'])
w.save(out/'项目进度.xlsx')
pdf=Canvas(str(out/'归档.pdf'),pagesize=A4)
for i in (1,2):
 pdf.setFont('Helvetica-Bold',32);pdf.setFillColorRGB(.06,.36,.32);pdf.drawString(58,742,'LanPad PDF - Page '+str(i));pdf.drawImage(str(out/'文档示意.png'),58,460);pdf.showPage()
pdf.save()
(out/'说明.txt').write_text('局域网工作台\n这是普通文本。\n第二行测试。',encoding='utf-8')
(out/'中文旧编码.txt').write_bytes('中文编码自动识别成功。'.encode('gbk'))
(out/'会议纪要.md').write_text('# 会议纪要\n\n**重要事项**\n\n> 手机和电脑共同编辑\n\n- [x] 预览文档\n- [ ] 飞书风格的表格\n\n|项目|状态|\n|---|---|\n|预览|可用|\n\n[不加载远程内容](https://example.invalid)\n\n<img src="https://example.invalid/dontload">',encoding='utf-8')
(out/'联系表.csv').write_text('编号,描述,完成\n1,"引号,逗号",完成\n2,"跨行\n测试",未开始',encoding='utf-8')
(out/'空文件.txt').write_bytes(b'')
(out/'不可解析.docx').write_bytes(b'not an office document')
(out/'上传.bin').write_bytes(b'U'*4750039)
print('Created',len(list(out.iterdir())),'files')
